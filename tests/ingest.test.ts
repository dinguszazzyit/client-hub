import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as ingest } from "../src/app/api/ingest/route";
import { draftRequestSchema } from "../src/lib/ingest/schema";
import { createMissiveDraft } from "../src/lib/missive/create-draft";
import { prisma } from "../src/lib/prisma";
import { seedFromCsv } from "../src/lib/seed/run";
import { readFileSync } from "fs";
import path from "path";
import { importMissiveConversation, loadMissiveContext } from "../src/lib/missive/import";
import type { MissiveConversation, MissiveMessage } from "../src/lib/missive/types";

const prefix = `vitest-${Date.now()}`;

async function postIngest(body: unknown, authorization = `Bearer ${process.env.INGEST_API_KEY}`) {
  return ingest(
    new Request("http://localhost/api/ingest", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

const message = {
  platform: "slack",
  externalId: `${prefix}-message`,
  direction: "inbound",
  sentAt: new Date().toISOString(),
  subject: "Vitest thread",
  bodyText: "Hello from the ingest test",
  sender: { name: "Pat Client", address: "pat@weekendbudget.com" },
  recipients: [{ name: "Betina", address: "bpaixao@dingusandzazzy.com" }],
  sourceUrl: "https://example.com/sample/ingest",
  thread: { externalId: `${prefix}-thread`, subject: "Vitest thread", status: "open" as const },
};

beforeAll(async () => {
  const csv = readFileSync(path.join(process.cwd(), "data", "am_lookup.csv"), "utf8");
  await seedFromCsv(csv);
  await seedFromCsv(csv);
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { actorEmail: "dev@dingusandzazzy.com", entityType: "draft" } });
  await prisma.draft.deleteMany({ where: { thread: { externalId: { startsWith: prefix } } } });
  await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.clientDomain.deleteMany({ where: { domain: { in: ["replace-me.example", "kept.example", "vitest-label.example"] } } });
  await prisma.client.deleteMany({ where: { name: { in: ["Vitest Label Co", "Test Co Seed"] } } });
  await prisma.am.deleteMany({ where: { email: "ada.seed-test@dingusandzazzy.com" } });
  await prisma.$disconnect();
});

describe("POST /api/ingest", () => {
  it("rejects missing and wrong credentials", async () => {
    const missing = await postIngest(message, "");
    expect(missing.status).toBe(401);
    const wrong = await postIngest(message, "Bearer nope");
    expect(wrong.status).toBe(401);
  });

  it("rejects an invalid body and unknown keys", async () => {
    const bad = await postIngest({ ...message, direction: "sideways" });
    expect(bad.status).toBe(400);
    const extra = await postIngest({ ...message, send: true });
    expect(extra.status).toBe(400);
  });

  it("upserts the same platform and external id once and can match a client domain", async () => {
    const first = await postIngest(message);
    expect(first.status).toBe(200);
    const created = await first.json();
    expect(created.upserted).toBe("created");
    expect(created.clientId).toBeTruthy();

    const second = await postIngest({ ...message, bodyText: "Hello from the ingest test, updated" });
    expect(second.status).toBe(200);
    const updated = await second.json();
    expect(updated.upserted).toBe("updated");
    expect(updated.messageId).toBe(created.messageId);

    const stored = await prisma.message.findMany({ where: { platform: "slack", externalId: message.externalId } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.bodyText).toContain("updated");
    const client = await prisma.client.findUnique({ where: { id: created.clientId } });
    expect(client?.name).toBe("Weekend Budget");
  });

  it("re-seeds lookup rows without duplicating clients and prunes changed domains", async () => {
    const before = await prisma.client.count();
    const mini = `client,status,domains,account_managers,missive_users,missive_label,squad,preferred_channel
Test Co Seed,active,replace-me.example,Ada Lovelace,Ada Lovelace <ada.seed-test@dingusandzazzy.com>,Test Co Seed,Squad 99,Email
`;
    await seedFromCsv(mini);
    await seedFromCsv(mini.replace("replace-me.example", "kept.example"));
    const after = await prisma.client.count();
    expect(after).toBe(before + 1);
    const domains = await prisma.clientDomain.findMany({ where: { client: { name: "Test Co Seed" } } });
    expect(domains.map((domain) => domain.domain)).toEqual(["kept.example"]);
  });
});

describe("missive import and drafts", () => {
  it("maps a labeled conversation once and logs a draft that is not sent", async () => {
    await prisma.client.upsert({
      where: { name: "Vitest Label Co" },
      create: {
        name: "Vitest Label Co",
        squad: "Test",
        status: "active",
        missiveLabelName: "Vitest Label",
        domains: { create: [{ domain: "vitest-label.example" }] },
      },
      update: { missiveLabelName: "Vitest Label" },
    });
    const conversation: MissiveConversation = {
      id: `${prefix}-convo`,
      subject: "Vitest conversation",
      last_activity_at: Math.floor(Date.now() / 1000),
      web_url: "https://example.com/sample/missive/vitest",
      shared_labels: [{ id: "label-vitest", name: "Vitest Label" }],
      assignee_emails: "bpaixao@dingusandzazzy.com",
      assignees: [{ email: "bpaixao@dingusandzazzy.com", name: "Betina Paixão" }],
      users: [{ email: "bpaixao@dingusandzazzy.com", closed: false }],
    };
    const messages: MissiveMessage[] = [
      {
        id: `${prefix}-msg`,
        preview: "Are we still on for Thursday?",
        delivered_at: Math.floor(Date.now() / 1000),
        from_field: { name: "Pat Client", address: "pat@vitest-label.example" },
        to_fields: [{ name: "Betina", address: "bpaixao@dingusandzazzy.com" }],
        subject: "Vitest conversation",
      },
    ];
    const ctx = await loadMissiveContext();
    await importMissiveConversation(conversation, messages, ctx);
    await importMissiveConversation(conversation, messages, ctx);
    const stored = await prisma.message.findMany({ where: { externalId: `${prefix}-msg` } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.direction).toBe("inbound");
    const thread = await prisma.thread.findUnique({
      where: { platform_externalId: { platform: "missive", externalId: `${prefix}-convo` } },
      include: { client: true },
    });
    expect(thread?.client?.name).toBe("Vitest Label Co");
    expect(thread?.needsReply).toBe(true);
    expect(thread?.replyFromAddress).toBe("bpaixao@dingusandzazzy.com");
    const labeled = await prisma.client.findUnique({ where: { name: "Vitest Label Co" } });
    expect(labeled?.missiveLabelId).toBe("label-vitest");

    const rejected = draftRequestSchema.safeParse({
      clientId: labeled!.id,
      threadId: thread!.id,
      body: "Thanks, drafting only.",
      send: true,
    });
    expect(rejected.success).toBe(false);

    const previousToken = process.env.MISSIVE_API_TOKEN;
    delete process.env.MISSIVE_API_TOKEN;
    const result = await createMissiveDraft({
      actorEmail: "dev@dingusandzazzy.com",
      actorName: "Dev account",
      clientId: labeled!.id,
      threadId: thread!.id,
      body: "Thanks, drafting only.",
    });
    if (previousToken === undefined) delete process.env.MISSIVE_API_TOKEN;
    else process.env.MISSIVE_API_TOKEN = previousToken;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(503);
    expect(result.error).toMatch(/Nothing was sent/);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: result.draftId } });
    expect(audit?.action).toBe("draft.create");
    expect(audit?.actorEmail).toBe("dev@dingusandzazzy.com");
    expect(audit?.metadata).toMatchObject({
      send: false,
      status: "failed",
      fromAddress: "bpaixao@dingusandzazzy.com",
    });
    const wrongFrom = await createMissiveDraft({
      actorEmail: "dev@dingusandzazzy.com",
      actorName: "Dev account",
      clientId: labeled!.id,
      threadId: thread!.id,
      body: "This From address is not ours.",
      fromAddress: "person@gmail.com",
    });
    expect(wrongFrom.ok).toBe(false);
    if (!wrongFrom.ok) {
      expect(wrongFrom.status).toBe(400);
      expect(wrongFrom.error).toMatch(/Nothing was sent/);
    }
    const draft = await prisma.draft.findUnique({ where: { id: result.draftId } });
    expect(draft?.status).toBe("failed");
    expect(JSON.stringify(draft?.raw ?? {})).not.toMatch(/"send":true/);
  });
});
