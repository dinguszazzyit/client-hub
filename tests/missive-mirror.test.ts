import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { removeMissiveDraft, syncMissiveDraft } from "../src/lib/missive/mirror-draft";
import type { MissiveHttp } from "../src/lib/missive/types";
import { setThreadMark } from "../src/lib/triage/marks";

const prefix = `mirror-${Date.now()}`;

describe("Missive draft mirror", () => {
  const previousOrg = process.env.MISSIVE_ORGANIZATION_ID;

  afterAll(async () => {
    if (previousOrg === undefined) delete process.env.MISSIVE_ORGANIZATION_ID;
    else process.env.MISSIVE_ORGANIZATION_ID = previousOrg;
    await prisma.threadMark.deleteMany({ where: { thread: { externalId: { startsWith: prefix } } } });
    await prisma.outboundMessage.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("creates an unsent shared draft, replaces it on edit, and never blocks the Hub row", async () => {
    process.env.MISSIVE_ORGANIZATION_ID = "org-1";
    const client = await prisma.client.create({ data: { name: `${prefix} Client`, squad: "Test" } });
    const thread = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-conv`,
        clientId: client.id,
        subject: "Homepage revision",
        replyFromAddress: "hi@dingusandzazzy.com",
        classification: "client",
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-in`,
        threadId: thread.id,
        clientId: client.id,
        direction: "inbound",
        senderAddress: "ada@client.test",
        recipients: [{ address: "hi@dingusandzazzy.com" }],
        bodyText: "Hello",
        sentAt: new Date(),
      },
    });
    const outbound = await prisma.outboundMessage.create({
      data: {
        threadId: thread.id,
        clientId: client.id,
        channel: "missive_email",
        fromAddress: "hi@dingusandzazzy.com",
        toAddress: "ada@client.test",
        cc: ["sam@client.test"],
        subject: "Re: Homepage revision",
        body: "Thanks Ada",
        status: "draft",
      },
    });

    const http = fakeMissive();
    const created = await syncMissiveDraft(outbound.id, { client: http.client });
    expect(created.status).toBe("synced");
    const posted = http.calls.find((call) => call.method === "POST");
    const body = posted?.body as { drafts: { send: boolean; organization: string; conversation: string; cc_fields: { address: string }[] } };
    expect(body.drafts.send).toBe(false);
    expect(body.drafts.organization).toBe("org-1");
    expect(body.drafts.conversation).toBe(`${prefix}-conv`);
    expect(body.drafts.cc_fields.map((field) => field.address)).toEqual(["sam@client.test"]);
    expect(JSON.stringify(body)).not.toMatch(/"send"\s*:\s*true/);
    const stored = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: outbound.id } });
    expect(stored.missiveDraftId).toBe("draft-1");
    expect(stored.missiveSyncStatus).toBe("synced");
    expect(stored.status).toBe("draft");

    await prisma.outboundMessage.update({ where: { id: outbound.id }, data: { body: "Thanks Ada, updated" } });
    http.calls.length = 0;
    const replaced = await syncMissiveDraft(outbound.id, { client: http.client });
    expect(replaced.status).toBe("synced");
    expect(http.calls.map((call) => call.method)).toEqual(["DELETE", "POST"]);
    expect(http.calls[0]?.path).toBe("/v1/drafts/draft-1");
    const again = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: outbound.id } });
    expect(again.missiveDraftId).toBe("draft-2");
    expect(again.body).toBe("Thanks Ada, updated");

    http.failPost = true;
    const failed = await syncMissiveDraft(outbound.id, { client: http.client });
    expect(failed.status).toBe("failed");
    const stillThere = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: outbound.id } });
    expect(stillThere.status).toBe("draft");
    expect(stillThere.missiveSyncStatus).toBe("failed");
    expect(stillThere.missiveDraftId).toBeNull();
  });

  it("skips other platforms and marked threads, and deletes the Missive draft when the Hub draft is removed", async () => {
    const clientRow = await prisma.client.create({ data: { name: `${prefix} Other`, squad: "Test" } });
    const slack = await prisma.thread.create({
      data: { platform: "slack", externalId: `${prefix}-slack`, clientId: clientRow.id, subject: "Slack" },
    });
    const slackDraft = await prisma.outboundMessage.create({
      data: {
        threadId: slack.id,
        clientId: clientRow.id,
        channel: "slack",
        fromAddress: "hub",
        toAddress: "client",
        body: "Hi",
        status: "draft",
      },
    });
    const http = fakeMissive();
    expect((await syncMissiveDraft(slackDraft.id, { client: http.client })).status).toBe("skipped");
    expect(http.calls).toHaveLength(0);

    const thread = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-marked`,
        clientId: clientRow.id,
        subject: "Promo",
        replyFromAddress: "hi@dingusandzazzy.com",
      },
    });
    const draft = await prisma.outboundMessage.create({
      data: {
        threadId: thread.id,
        clientId: clientRow.id,
        channel: "missive_email",
        fromAddress: "hi@dingusandzazzy.com",
        toAddress: "ada@client.test",
        body: "Promo reply",
        status: "draft",
        missiveDraftId: "draft-keep",
        missiveSyncStatus: "synced",
      },
    });
    const marked = await setThreadMark({ kind: "admin", email: "it@dingusandzazzy.com", amId: null }, thread.id, "promotion");
    expect(marked.ok).toBe(true);
    const removed = await removeMissiveDraft(draft.id, { client: http.client });
    expect(removed.status).toBe("removed");
    expect(http.calls.some((call) => call.method === "DELETE" && call.path === "/v1/drafts/draft-keep")).toBe(true);
    const after = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: draft.id } });
    expect(after.missiveDraftId).toBeNull();
    expect(after.status).toBe("draft");
  });
});

function fakeMissive() {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let posts = 0;
  const state = { failPost: false, calls };
  const client: MissiveHttp = {
    get: async (path) => {
      calls.push({ method: "GET", path });
      return {};
    },
    post: async (path, body) => {
      calls.push({ method: "POST", path, body });
      if (state.failPost) throw new Error("Missive is down");
      posts += 1;
      return { drafts: { id: `draft-${posts}` } };
    },
    patch: async (path, body) => {
      calls.push({ method: "PATCH", path, body });
      return {};
    },
    delete: async (path) => {
      calls.push({ method: "DELETE", path });
      return {};
    },
  };
  return { client, calls, get failPost() { return state.failPost; }, set failPost(value: boolean) { state.failPost = value; } };
}
