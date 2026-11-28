import { prisma } from "@/lib/prisma";
import { channelTokens, type SidebarClient } from "@/lib/filters";

export async function loadSidebar(userEmail: string): Promise<SidebarClient[]> {
  const [clients, replyCounts, inboundMax, reads] = await Promise.all([
    prisma.client.findMany({
      include: {
        ams: { include: { am: true } },
        channels: { where: { preferred: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.thread.groupBy({
      by: ["clientId"],
      where: { needsReply: true, status: "open", clientId: { not: null } },
      _count: { _all: true },
    }),
    prisma.message.groupBy({
      by: ["clientId"],
      where: { direction: "inbound", clientId: { not: null } },
      _max: { sentAt: true },
    }),
    prisma.readState.findMany({ where: { userEmail } }),
  ]);

  const replies = new Map(replyCounts.map((row) => [row.clientId, row._count._all]));
  const inbound = new Map(inboundMax.map((row) => [row.clientId, row._max.sentAt]));
  const readAt = new Map(reads.map((row) => [row.clientId, row.lastReadAt]));

  return clients.map((client) => {
    const latestInbound = inbound.get(client.id) ?? null;
    const lastRead = readAt.get(client.id) ?? null;
    const names = [
      ...client.channels.map((channel) => channel.name || ""),
      ...channelTokens(client.preferredChannel),
    ].filter(Boolean);
    return {
      id: client.id,
      name: client.name,
      squad: client.squad,
      status: client.status,
      preferredChannel: client.preferredChannel,
      ams: client.ams.map((link) => ({ id: link.am.id, name: link.am.name })),
      channelNames: [...new Set(names)],
      needsReply: replies.get(client.id) ?? 0,
      unread: Boolean(latestInbound && (!lastRead || latestInbound > lastRead)),
    };
  });
}

export async function markClientRead(userEmail: string, clientId: string) {
  await prisma.readState.upsert({
    where: { userEmail_clientId: { userEmail, clientId } },
    create: { userEmail, clientId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });
}

export async function hasSampleMessages() {
  const count = await prisma.message.count({ where: { sample: true } });
  return count > 0;
}

export async function getDashboard() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [clientCount, messageCount, awaitingCount, awaiting, byClient, byAm, sampleCount] = await Promise.all([
    prisma.client.count({ where: { status: "active" } }),
    prisma.message.count({ where: { sentAt: { gte: since } } }),
    prisma.thread.count({ where: { needsReply: true, status: "open" } }),
    prisma.thread.findMany({
      where: { needsReply: true, status: "open" },
      orderBy: { lastInboundAt: "asc" },
      include: { client: true, assignee: true },
      take: 12,
    }),
    prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
      SELECT c.id, c.name, COUNT(m.id)::int AS count
      FROM messages m
      JOIN clients c ON c.id = m.client_id
      WHERE m.sent_at >= ${since}
      GROUP BY c.id, c.name
      ORDER BY COUNT(m.id) DESC
      LIMIT 8
    `,
    prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
      SELECT a.id, a.name, COUNT(m.id)::int AS count
      FROM messages m
      JOIN threads t ON t.id = m.thread_id
      JOIN ams a ON a.id = t.assignee_am_id
      WHERE m.sent_at >= ${since}
      GROUP BY a.id, a.name
      ORDER BY COUNT(m.id) DESC
      LIMIT 8
    `,
    prisma.message.count({ where: { sample: true } }),
  ]);

  return {
    since,
    clientCount,
    messageCount,
    awaitingCount,
    awaiting,
    byClient: byClient.map((row) => ({ ...row, count: Number(row.count) })),
    byAm: byAm.map((row) => ({ ...row, count: Number(row.count) })),
    sampleCount,
  };
}

export async function getClientPage(id: string) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      ams: { include: { am: true } },
      domains: { orderBy: { domain: "asc" } },
      channels: { where: { preferred: true }, orderBy: { name: "asc" } },
    },
  });
  if (!client) return null;

  const [messages, openThreads, lastInbound, lastOutbound, messages30, drafts, missiveThreads, aliasRows] = await Promise.all([
    prisma.message.findMany({
      where: { clientId: id },
      orderBy: { sentAt: "desc" },
      take: 300,
      include: { thread: true },
    }),
    prisma.thread.count({ where: { clientId: id, status: "open" } }),
    prisma.message.findFirst({
      where: { clientId: id, direction: "inbound" },
      orderBy: { sentAt: "desc" },
    }),
    prisma.message.findFirst({
      where: { clientId: id, direction: "outbound" },
      orderBy: { sentAt: "desc" },
    }),
    prisma.message.count({ where: { clientId: id, sentAt: { gte: since } } }),
    prisma.draft.findMany({
      where: { clientId: id },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.thread.findMany({
      where: { clientId: id, platform: "missive" },
      orderBy: { lastActivityAt: "desc" },
      take: 20,
    }),
    prisma.thread.findMany({
      where: { clientId: id, replyFromAddress: { not: null } },
      select: { replyFromAddress: true },
      distinct: ["replyFromAddress"],
    }),
  ]);

  const replyAliases = [...new Set(aliasRows.flatMap((row) => (row.replyFromAddress ? [row.replyFromAddress] : [])))].sort();
  return { client, messages, openThreads, lastInbound, lastOutbound, messages30, drafts, missiveThreads, replyAliases };
}

export async function searchMessages(query: string) {
  const q = query.trim();
  if (q.length < 2) return [];
  return prisma.message.findMany({
    where: {
      OR: [
        { bodyText: { contains: q, mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { senderName: { contains: q, mode: "insensitive" } },
        { senderAddress: { contains: q, mode: "insensitive" } },
        { thread: { subject: { contains: q, mode: "insensitive" } } },
      ],
    },
    orderBy: { sentAt: "desc" },
    take: 50,
    include: { thread: true, client: true },
  });
}
