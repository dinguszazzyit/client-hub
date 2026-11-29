import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { startBotDraft } from "../src/lib/bot/drafts";
import { loadSidebar } from "../src/lib/queries";
import { getAdminAnalytics } from "../src/lib/sla/analytics";
import { getReplyDesk } from "../src/lib/sla/desk";
import { clearThreadMark, setThreadMark } from "../src/lib/triage/marks";

const prefix = `triage-${Date.now()}`;

describe("marked threads drop out of the counts", () => {
  afterAll(async () => {
    await prisma.threadMark.deleteMany({ where: { thread: { externalId: { startsWith: prefix } } } });
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.clientAm.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.am.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("excludes a promotion from waiting, age buckets, reply time, the client list, and bot drafts", async () => {
    const owner = await prisma.am.create({ data: { name: `${prefix} Owner`, email: `${prefix}-a@dingusandzazzy.com`, role: "am" } });
    const other = await prisma.am.create({ data: { name: `${prefix} Other`, email: `${prefix}-b@dingusandzazzy.com`, role: "am" } });
    const client = await prisma.client.create({ data: { name: `${prefix} Client`, squad: "Test" } });
    await prisma.clientAm.create({ data: { clientId: client.id, amId: owner.id } });
    const inboundAt = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000);
    const thread = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-thread`,
        clientId: client.id,
        subject: "A newsletter",
        status: "open",
        needsReply: true,
        classification: "client",
        lastInboundAt: inboundAt,
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-in`,
        threadId: thread.id,
        clientId: client.id,
        direction: "inbound",
        recipients: [],
        bodyText: "Sale",
        sentAt: inboundAt,
      },
    });
    await prisma.message.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-out`,
        threadId: thread.id,
        clientId: client.id,
        direction: "outbound",
        recipients: [],
        bodyText: "Thanks",
        sentAt: new Date(inboundAt.getTime() + 60 * 60 * 1000),
      },
    });

    const filters = { from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), to: new Date(), clientId: client.id, amId: null };
    const before = await getReplyDesk({ kind: "clients", ids: [client.id] });
    expect(before.threads.some((row) => row.id === thread.id)).toBe(true);
    expect(before.waiting7).toBeGreaterThanOrEqual(1);
    expect(before.waiting10).toBeGreaterThanOrEqual(1);
    const speed = await getAdminAnalytics(filters);
    expect(speed.replies).toBe(1);

    const ownerView = { kind: "am" as const, email: owner.email, amId: owner.id, clientIds: [client.id] };
    const denied = await setThreadMark(
      { kind: "am", email: other.email, amId: other.id, clientIds: [] },
      thread.id,
      "promotion",
    );
    expect(denied.ok).toBe(false);

    const marked = await setThreadMark(ownerView, thread.id, "promotion");
    expect(marked.ok).toBe(true);
    const after = await getReplyDesk({ kind: "clients", ids: [client.id] });
    expect(after.threads.some((row) => row.id === thread.id)).toBe(false);
    expect(after.waiting).toBe(before.waiting - 1);
    expect(after.waiting7).toBe(before.waiting7 - 1);
    expect(after.waiting10).toBe(before.waiting10 - 1);
    const hidden = await getAdminAnalytics(filters);
    expect(hidden.replies).toBe(0);
    expect(hidden.waiting7).toBe(0);

    const sidebar = await loadSidebar(owner.email, { kind: "clients", ids: [client.id] });
    const row = sidebar.find((item) => item.id === client.id);
    expect(row?.needsReply).toBe(0);
    expect(row?.waiting7).toBe(0);

    const draft = await startBotDraft({ thread_id: thread.id });
    expect(draft.ok).toBe(false);
    if (!draft.ok) expect(draft.status).toBe(409);

    const undone = await clearThreadMark({ kind: "admin", email: "it@dingusandzazzy.com", amId: null }, thread.id);
    expect(undone.ok).toBe(true);
    const restored = await getReplyDesk({ kind: "clients", ids: [client.id] });
    expect(restored.threads.some((item) => item.id === thread.id)).toBe(true);
  });
});
