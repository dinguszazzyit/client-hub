import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { parseThreadFilter } from "../src/lib/filters";
import { getClientPage, listFilteredThreads, loadSidebar, markThreadRead, markThreadsRead } from "../src/lib/queries";

const prefix = `filters-${Date.now()}`;
const emailA = `${prefix}-a@dingusandzazzy.com`;
const emailB = `${prefix}-b@dingusandzazzy.com`;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

describe("thread filter query string", () => {
  it("accepts only the badge filters", () => {
    expect(parseThreadFilter("unread")).toBe("unread");
    expect(parseThreadFilter("waiting")).toBe("waiting");
    expect(parseThreadFilter("waiting7")).toBe("waiting7");
    expect(parseThreadFilter("waiting10")).toBe("waiting10");
    expect(parseThreadFilter("all")).toBeNull();
    expect(parseThreadFilter("")).toBeNull();
    expect(parseThreadFilter(null)).toBeNull();
  });
});

describe("filtered thread lists match the sidebar badges", () => {
  afterAll(async () => {
    await prisma.taskRequest.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.outboundMessage.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.threadRead.deleteMany({ where: { thread: { externalId: { startsWith: prefix } } } });
    await prisma.threadMark.deleteMany({ where: { thread: { externalId: { startsWith: prefix } } } });
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("uses the same waiting and unread definitions, per viewer, and marks only the opened threads", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Fuel`, squad: "Test" } });
    const other = await prisma.client.create({ data: { name: `${prefix} Other`, squad: "Test" } });
    const recentAt = daysAgo(2);
    const weekAt = daysAgo(8);
    const oldAt = daysAgo(12);
    const activity = {
      recent: daysAgo(1),
      week: weekAt,
      old: oldAt,
      draft: new Date(),
      task: new Date(Date.now() - 60 * 1000),
      closed: daysAgo(11),
      answered: daysAgo(3),
    };

    async function thread(externalId: string, data: Parameters<typeof prisma.thread.create>[0]["data"]) {
      return prisma.thread.create({ data: { platform: "missive", externalId: `${prefix}-${externalId}`, ...data } });
    }

    const tRecent = await thread("recent", {
      clientId: client.id,
      subject: "Recent",
      status: "open",
      needsReply: true,
      lastInboundAt: recentAt,
      lastActivityAt: activity.recent,
    });
    const tWeek = await thread("week", {
      clientId: client.id,
      subject: "Eight days",
      status: "open",
      needsReply: true,
      classification: "client",
      lastInboundAt: weekAt,
      lastActivityAt: activity.week,
    });
    const tOld = await thread("old", {
      clientId: client.id,
      subject: "Twelve days",
      status: "open",
      needsReply: true,
      classification: "client",
      lastInboundAt: oldAt,
      lastActivityAt: activity.old,
    });
    const tDraft = await thread("draft", {
      clientId: client.id,
      subject: "Draft only",
      status: "open",
      needsReply: true,
      classification: "client",
      lastActivityAt: activity.draft,
    });
    const tClosed = await thread("closed", {
      clientId: client.id,
      subject: "Closed",
      status: "closed",
      needsReply: true,
      classification: "client",
      lastInboundAt: oldAt,
      lastActivityAt: activity.closed,
    });
    const tMarked = await thread("marked", {
      clientId: client.id,
      subject: "Marked",
      status: "open",
      needsReply: true,
      classification: "client",
      lastInboundAt: oldAt,
      lastActivityAt: oldAt,
    });
    const tNotClient = await thread("not-client", {
      clientId: client.id,
      subject: "Not client",
      status: "open",
      needsReply: true,
      classification: "not_client",
      lastInboundAt: oldAt,
      lastActivityAt: oldAt,
    });
    const tAnswered = await thread("answered", {
      clientId: client.id,
      subject: "Answered",
      status: "open",
      needsReply: false,
      classification: "client",
      lastInboundAt: oldAt,
      lastActivityAt: activity.answered,
    });
    const tTask = await thread("task", {
      clientId: client.id,
      subject: "Task ready",
      status: "open",
      needsReply: false,
      classification: "client",
      lastActivityAt: activity.task,
    });
    const tElsewhere = await thread("elsewhere", {
      clientId: other.id,
      subject: "Other client",
      status: "open",
      needsReply: true,
      classification: "client",
      lastInboundAt: oldAt,
      lastActivityAt: oldAt,
    });

    async function inbound(externalId: string, threadId: string, clientId: string, sentAt: Date) {
      await prisma.message.create({
        data: {
          platform: "missive",
          externalId: `${prefix}-${externalId}`,
          threadId,
          clientId,
          direction: "inbound",
          recipients: [],
          bodyText: externalId,
          sentAt,
        },
      });
    }

    await inbound("recent", tRecent.id, client.id, recentAt);
    await inbound("week", tWeek.id, client.id, weekAt);
    await inbound("old", tOld.id, client.id, oldAt);
    await inbound("closed", tClosed.id, client.id, oldAt);
    await inbound("marked", tMarked.id, client.id, oldAt);
    await inbound("not-client", tNotClient.id, client.id, oldAt);
    await inbound("answered", tAnswered.id, client.id, oldAt);
    await inbound("elsewhere", tElsewhere.id, other.id, oldAt);
    await prisma.outboundMessage.create({
      data: {
        threadId: tDraft.id,
        clientId: client.id,
        channel: "missive_email",
        fromAddress: "hi@dingusandzazzy.com",
        toAddress: "client@example.com",
        body: "A draft",
        status: "draft",
        source: "bot",
      },
    });
    await prisma.outboundMessage.create({
      data: {
        threadId: tWeek.id,
        clientId: client.id,
        channel: "missive_email",
        fromAddress: "hi@dingusandzazzy.com",
        toAddress: "client@example.com",
        body: "Old draft",
        status: "draft",
        source: "bot",
        createdAt: daysAgo(9),
      },
    });
    await prisma.taskRequest.create({
      data: { threadId: tTask.id, clientId: client.id, requestedBy: emailA, status: "ready" },
    });
    await prisma.threadMark.create({
      data: { threadId: tMarked.id, kind: "promotion", markedByEmail: emailA },
    });
    await prisma.threadRead.create({
      data: { userEmail: emailA, threadId: tWeek.id, lastReadAt: new Date() },
    });

    const scope = { kind: "all" as const };
    const rowA = (await loadSidebar(emailA, scope)).find((item) => item.id === client.id);
    const rowB = (await loadSidebar(emailB, scope)).find((item) => item.id === client.id);
    const otherRow = (await loadSidebar(emailA, scope)).find((item) => item.id === other.id);
    expect(rowA?.needsReply).toBe(4);
    expect(rowA?.waiting7).toBe(2);
    expect(rowA?.waiting10).toBe(1);
    expect(rowA?.unreadCount).toBe(6);
    expect(rowB?.unreadCount).toBe(7);
    expect(otherRow?.needsReply).toBe(1);

    const waiting = await listFilteredThreads(client.id, "waiting", emailA);
    const waiting7 = await listFilteredThreads(client.id, "waiting7", emailA);
    const waiting10 = await listFilteredThreads(client.id, "waiting10", emailA);
    const unreadA = await listFilteredThreads(client.id, "unread", emailA);
    const unreadB = await listFilteredThreads(client.id, "unread", emailB);
    expect(waiting.map((thread) => thread.id)).toEqual([tOld.id, tWeek.id, tRecent.id, tDraft.id]);
    expect(waiting7.map((thread) => thread.id)).toEqual([tOld.id, tWeek.id]);
    expect(waiting10.map((thread) => thread.id)).toEqual([tOld.id]);
    expect(unreadA.map((thread) => thread.id)).toEqual([tDraft.id, tTask.id, tRecent.id, tAnswered.id, tClosed.id, tOld.id]);
    expect(unreadB).toHaveLength(rowB?.unreadCount ?? -1);
    expect(unreadB.some((thread) => thread.id === tWeek.id)).toBe(true);
    expect(waiting).toHaveLength(rowA?.needsReply ?? -1);
    expect(waiting7).toHaveLength(rowA?.waiting7 ?? -1);
    expect(waiting10).toHaveLength(rowA?.waiting10 ?? -1);
    expect(unreadA).toHaveLength(rowA?.unreadCount ?? -1);
    expect(waiting.some((thread) => thread.id === tElsewhere.id || thread.id === tClosed.id || thread.id === tMarked.id)).toBe(false);

    const filteredPage = await getClientPage(client.id, scope, { filter: "waiting", userEmail: emailA });
    expect(filteredPage?.missiveThreads.map((thread) => thread.id)).toEqual(waiting.map((thread) => thread.id));
    const openPage = await getClientPage(client.id, scope);
    expect(openPage?.missiveThreads).toHaveLength(9);
    expect(openPage?.missiveThreads.some((thread) => thread.id === tClosed.id)).toBe(true);
    expect(await getClientPage(client.id, { kind: "clients", ids: [other.id] }, { filter: "waiting", userEmail: emailA })).toBeNull();

    await markThreadRead(emailA, tRecent.id, null);
    const afterOne = await listFilteredThreads(client.id, "unread", emailA);
    expect(afterOne.map((thread) => thread.id)).not.toContain(tRecent.id);
    expect(afterOne).toHaveLength(5);
    expect((await loadSidebar(emailA, scope)).find((item) => item.id === client.id)?.unreadCount).toBe(5);
    expect((await listFilteredThreads(client.id, "waiting", emailA))).toHaveLength(4);
    expect((await loadSidebar(emailB, scope)).find((item) => item.id === client.id)?.unreadCount).toBe(7);

    const readsBefore = await prisma.threadRead.count({ where: { userEmail: emailA, thread: { clientId: client.id } } });
    await markThreadsRead(emailA, [], null);
    await markThreadsRead(emailA, [tClosed.id, tAnswered.id, tClosed.id], null);
    const marked = await prisma.threadRead.findMany({
      where: { userEmail: emailA, threadId: { in: [tClosed.id, tAnswered.id] } },
    });
    expect(marked).toHaveLength(2);
    expect(marked[0]?.lastReadAt.getTime()).toBe(marked[1]?.lastReadAt.getTime());
    const readsAfter = await prisma.threadRead.count({ where: { userEmail: emailA, thread: { clientId: client.id } } });
    expect(readsAfter).toBe(readsBefore + 2);
    const unreadLeft = await listFilteredThreads(client.id, "unread", emailA);
    expect(unreadLeft.map((thread) => thread.id)).toEqual([tDraft.id, tTask.id, tOld.id]);

    await prisma.$executeRaw`UPDATE thread_reads SET last_read_at = TIMESTAMP '1970-01-01' WHERE user_email = ${emailA} AND thread_id = ${tDraft.id}`;
    await markThreadRead(emailA, tDraft.id, null);
    const reread = await prisma.threadRead.findUnique({ where: { userEmail_threadId: { userEmail: emailA, threadId: tDraft.id } } });
    expect(reread?.lastReadAt.getTime()).toBeGreaterThan(new Date("1971-01-01").getTime());
    expect((await listFilteredThreads(client.id, "unread", emailA)).some((thread) => thread.id === tDraft.id)).toBe(false);
  });
});
