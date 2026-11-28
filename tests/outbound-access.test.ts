import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { resolveViewer } from "../src/lib/access";
import { getClientPage, loadSidebar, searchMessages } from "../src/lib/queries";
import { scopeFromViewer } from "../src/lib/access";
import { assertMissiveSendFrom, isDzEmail } from "../src/lib/outbound/policy";
import { queueOutbound } from "../src/lib/outbound/queue";
import { claimOutboundSend, sendApprovedOutbound } from "../src/lib/outbound/send";

const prefix = `access-${Date.now()}`;

describe("roles and approved sending", () => {
  const previousAdmins = process.env.ADMIN_EMAILS;

  afterAll(async () => {
    if (previousAdmins === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previousAdmins;
    await prisma.outboundMessage.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.am.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("scopes clients, search, and pages to the signed-in AM", async () => {
    const amA = await prisma.am.create({ data: { email: `${prefix}-a@dingusandzazzy.com`, name: "A", role: "am" } });
    const amB = await prisma.am.create({ data: { email: `${prefix}-b@dingusandzazzy.com`, name: "B", role: "am" } });
    const clientA = await prisma.client.create({ data: { name: `${prefix} Alpha`, squad: "Test" } });
    const clientB = await prisma.client.create({ data: { name: `${prefix} Beta`, squad: "Test" } });
    await prisma.clientAm.create({ data: { clientId: clientA.id, amId: amA.id } });
    await prisma.clientAm.create({ data: { clientId: clientB.id, amId: amB.id } });
    const threadA = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-thread-a`,
        clientId: clientA.id,
        subject: "Alpha thread",
        replyFromAddress: "hi@dingusandzazzy.com",
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-msg-a`,
        threadId: threadA.id,
        clientId: clientA.id,
        direction: "inbound",
        senderAddress: "pat@alpha.example",
        recipients: [{ address: "hi@dingusandzazzy.com" }],
        bodyText: `${prefix} secret alpha note`,
        sentAt: new Date(),
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-msg-b`,
        threadId: (
          await prisma.thread.create({
            data: { platform: "missive", externalId: `${prefix}-thread-b`, clientId: clientB.id, subject: "Beta" },
          })
        ).id,
        clientId: clientB.id,
        direction: "inbound",
        senderAddress: "pat@beta.example",
        recipients: [],
        bodyText: `${prefix} secret beta note`,
        sentAt: new Date(),
      },
    });

    const viewerA = await resolveViewer(amA.email);
    const scopeA = scopeFromViewer(viewerA);
    const sidebar = await loadSidebar(amA.email, scopeA);
    expect(sidebar.map((client) => client.name)).toEqual([`${prefix} Alpha`]);
    expect(await getClientPage(clientB.id, scopeA)).toBeNull();
    expect((await getClientPage(clientA.id, scopeA))?.client.name).toBe(`${prefix} Alpha`);
    const found = await searchMessages(prefix, scopeA);
    expect(found.map((message) => message.clientId)).toEqual([clientA.id]);

    process.env.ADMIN_EMAILS = `${prefix}-boss@dingusandzazzy.com`;
    const boss = await resolveViewer(`${prefix}-boss@dingusandzazzy.com`);
    expect(boss.kind).toBe("admin");
    const bossSidebar = await loadSidebar(boss.email, scopeFromViewer(boss));
    expect(bossSidebar.some((client) => client.name === `${prefix} Beta`)).toBe(true);

    const stranger = await resolveViewer(`${prefix}-new@dingusandzazzy.com`);
    expect(stranger.kind).toBe("unassigned");
    expect(await loadSidebar(stranger.email, scopeFromViewer(stranger))).toEqual([]);
  });

  it("requires a D&Z from address and an assigned approver", async () => {
    expect(isDzEmail("person@gmail.com")).toBe(false);
    expect(isDzEmail("hi@dingusandzazzy.com")).toBe(true);
    expect(() => assertMissiveSendFrom({ fromAddress: "person@gmail.com", replyFromAddress: "person@gmail.com" })).toThrow(/non-D&Z/);
    expect(() => assertMissiveSendFrom({ fromAddress: "media@dingusandzazzy.com", replyFromAddress: "hi@dingusandzazzy.com" })).toThrow(/reply-from/);

    const am = await prisma.am.findFirst({ where: { email: `${prefix}-a@dingusandzazzy.com` } });
    const other = await prisma.am.findFirst({ where: { email: `${prefix}-b@dingusandzazzy.com` } });
    const clientA = await prisma.client.findFirst({ where: { name: `${prefix} Alpha` } });
    const clientB = await prisma.client.findFirst({ where: { name: `${prefix} Beta` } });
    const thread = await prisma.thread.findFirst({ where: { externalId: `${prefix}-thread-a` } });
    expect(am && other && clientA && clientB && thread).toBeTruthy();

    const viewerA = await resolveViewer(am!.email);
    const viewerB = await resolveViewer(other!.email);
    const stranger = await resolveViewer(`${prefix}-new@dingusandzazzy.com`);
    const denied = await queueOutbound({
      viewer: stranger,
      threadId: thread!.id,
      clientId: clientA!.id,
      body: "nope",
      action: "approve",
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);

    const otherClient = await queueOutbound({
      viewer: viewerB,
      threadId: thread!.id,
      clientId: clientA!.id,
      body: "not mine",
      action: "approve",
    });
    expect(otherClient.ok).toBe(false);

    const draft = await queueOutbound({
      viewer: viewerA,
      threadId: thread!.id,
      clientId: clientA!.id,
      body: "hold this",
      action: "draft",
    });
    expect(draft.ok).toBe(true);
    if (draft.ok) expect(draft.outboundStatus).toBe("draft");

    const calls: string[] = [];
    const before = await sendApprovedOutbound(async () => {
      calls.push("sent");
      return { externalId: `${prefix}-should-not-send` };
    });
    expect(before.sent).toBe(0);
    expect(calls).toEqual([]);

    const approved = await queueOutbound({
      viewer: viewerA,
      threadId: thread!.id,
      clientId: clientA!.id,
      body: "please send",
      action: "approve",
    });
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    const row = await prisma.outboundMessage.findUnique({ where: { id: approved.id } });
    expect(row?.status).toBe("approved");
    expect(row?.approvedByEmail).toBe(am!.email);
    expect(row?.fromAddress).toBe("hi@dingusandzazzy.com");

    const firstClaim = await claimOutboundSend(approved.id);
    const secondClaim = await claimOutboundSend(approved.id);
    expect(firstClaim.count).toBe(1);
    expect(secondClaim.count).toBe(0);
    await prisma.outboundMessage.update({ where: { id: approved.id }, data: { status: "approved", attempts: 1 } });

    const sent = await sendApprovedOutbound(async () => ({ externalId: `${prefix}-sent-1` }));
    expect(sent.sent).toBe(1);
    const again = await sendApprovedOutbound(async () => {
      throw new Error("should not send twice");
    });
    expect(again.sent).toBe(0);
    const stored = await prisma.message.findUnique({
      where: { platform_externalId: { platform: "missive", externalId: `${prefix}-sent-1` } },
    });
    expect(stored?.direction).toBe("outbound");
  });

  it("does not deliver a non-D&Z from address", async () => {
    const client = await prisma.client.findFirst({ where: { name: `${prefix} Alpha` } });
    const thread = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-bad-from`,
        clientId: client!.id,
        replyFromAddress: "person@gmail.com",
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-bad-inbound`,
        threadId: thread.id,
        clientId: client!.id,
        direction: "inbound",
        senderAddress: "pat@alpha.example",
        recipients: [{ address: "person@gmail.com" }],
        bodyText: "hi",
        sentAt: new Date(),
      },
    });
    const am = await resolveViewer(`${prefix}-a@dingusandzazzy.com`);
    const queued = await queueOutbound({
      viewer: am,
      threadId: thread.id,
      clientId: client!.id,
      body: "bad from",
      action: "approve",
    });
    expect(queued.ok).toBe(false);
    if (!queued.ok) expect(queued.error).toMatch(/non-D&Z/);
  });
});
