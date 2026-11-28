import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clientIdWhere, clientWhere, type AccessScope } from "@/lib/access";
import { channelTokens, type SidebarClient } from "@/lib/filters";

export async function loadSidebar(userEmail: string, scope: AccessScope): Promise<SidebarClient[]> {
  const scoped = clientIdWhere(scope);
  const [clients, replyCounts, unreadRows, messageCounts] = await Promise.all([
    prisma.client.findMany({
      where: clientWhere(scope),
      include: {
        ams: { include: { am: true } },
        channels: { where: { preferred: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.thread.groupBy({
      by: ["clientId"],
      where: { needsReply: true, status: "open", OR: [{ classification: null }, { classification: "client" }], ...scoped },
      _count: { _all: true },
    }),
    unreadThreadCounts(userEmail, scope),
    prisma.message.groupBy({
      by: ["clientId"],
      where: scoped,
      _count: { _all: true },
    }),
  ]);

  const replies = new Map(replyCounts.map((row) => [row.clientId, row._count._all]));
  const unreadCounts = new Map(unreadRows.map((row) => [row.clientId, row.count]));
  const messagesByClient = new Map(messageCounts.map((row) => [row.clientId, row._count._all]));

  return clients.map((client) => {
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
      unreadCount: unreadCounts.get(client.id) ?? 0,
      unread: (unreadCounts.get(client.id) ?? 0) > 0,
      hasMessages: (messagesByClient.get(client.id) ?? 0) > 0,
    };
  });
}

async function unreadThreadCounts(userEmail: string, scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && scope.ids.length === 0)) return [];
  const scopeSql =
    scope.kind === "clients"
      ? Prisma.sql`AND t.client_id IN (${Prisma.join(scope.ids)})`
      : Prisma.empty;
  return prisma.$queryRaw<{ clientId: string; count: number }[]>`
    SELECT t.client_id AS "clientId", COUNT(*)::int AS count
    FROM threads t
    LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_email = ${userEmail}
    WHERE t.client_id IS NOT NULL
      AND COALESCE(t.classification, 'client') = 'client'
      ${scopeSql}
      AND (
        EXISTS (
          SELECT 1 FROM messages m
          WHERE m.thread_id = t.id
            AND m.direction = 'inbound'
            AND m.sent_at > COALESCE(r.last_read_at, TIMESTAMP '1970-01-01')
        )
        OR EXISTS (
          SELECT 1 FROM outbound_messages o
          WHERE o.thread_id = t.id
            AND o.source = 'bot'
            AND o.status = 'draft'
            AND o.created_at > COALESCE(r.last_read_at, TIMESTAMP '1970-01-01')
        )
        OR EXISTS (
          SELECT 1 FROM task_requests tr
          WHERE tr.thread_id = t.id
            AND tr.status = 'ready'
            AND tr.updated_at > COALESCE(r.last_read_at, TIMESTAMP '1970-01-01')
        )
      )
    GROUP BY t.client_id
  `;
}

export async function markThreadsRead(userEmail: string, clientId: string, amId?: string | null) {
  const threads = await prisma.thread.findMany({ where: { clientId }, select: { id: true } });
  const now = new Date();
  for (const thread of threads) {
    await prisma.threadRead.upsert({
      where: { userEmail_threadId: { userEmail, threadId: thread.id } },
      create: { userEmail, threadId: thread.id, amId: amId ?? null, lastReadAt: now },
      update: { lastReadAt: now, amId: amId ?? null },
    });
  }
}

export async function markClientRead(userEmail: string, clientId: string) {
  await prisma.readState.upsert({
    where: { userEmail_clientId: { userEmail, clientId } },
    create: { userEmail, clientId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });
}

export async function hasSampleMessages(scope: AccessScope) {
  const count = await prisma.message.count({ where: { sample: true, ...clientIdWhere(scope) } });
  return count > 0;
}

export async function getDashboard(scope: AccessScope) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const clients = clientWhere(scope);
  const scoped = clientIdWhere(scope);
  const [clientCount, messageCount, awaitingCount, awaiting, byClient, byAm, sampleCount] = await Promise.all([
    prisma.client.count({ where: { status: "active", ...clients } }),
    prisma.message.count({ where: { sentAt: { gte: since }, ...scoped } }),
    prisma.thread.count({ where: { needsReply: true, status: "open", OR: [{ classification: null }, { classification: "client" }], ...scoped } }),
    prisma.thread.findMany({
      where: { needsReply: true, status: "open", OR: [{ classification: null }, { classification: "client" }], ...scoped },
      orderBy: { lastInboundAt: "asc" },
      include: { client: true, assignee: true },
      take: 12,
    }),
    volumeByClient(since, scope),
    volumeByAm(since, scope),
    prisma.message.count({ where: { sample: true, ...scoped } }),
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

async function volumeByClient(since: Date, scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && scope.ids.length === 0)) return [];
  if (scope.kind === "clients") {
    return prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
      SELECT c.id, c.name, COUNT(m.id)::int AS count
      FROM messages m
      JOIN clients c ON c.id = m.client_id
      WHERE m.sent_at >= ${since} AND c.id IN (${Prisma.join(scope.ids)})
      GROUP BY c.id, c.name
      ORDER BY COUNT(m.id) DESC
      LIMIT 8
    `;
  }
  return prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
    SELECT c.id, c.name, COUNT(m.id)::int AS count
    FROM messages m
    JOIN clients c ON c.id = m.client_id
    WHERE m.sent_at >= ${since}
    GROUP BY c.id, c.name
    ORDER BY COUNT(m.id) DESC
    LIMIT 8
  `;
}

async function volumeByAm(since: Date, scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && scope.ids.length === 0)) return [];
  if (scope.kind === "clients") {
    return prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
      SELECT a.id, a.name, COUNT(m.id)::int AS count
      FROM messages m
      JOIN threads t ON t.id = m.thread_id
      JOIN ams a ON a.id = t.assignee_am_id
      WHERE m.sent_at >= ${since} AND t.client_id IN (${Prisma.join(scope.ids)})
      GROUP BY a.id, a.name
      ORDER BY COUNT(m.id) DESC
      LIMIT 8
    `;
  }
  return prisma.$queryRaw<{ id: string; name: string; count: number }[]>`
    SELECT a.id, a.name, COUNT(m.id)::int AS count
    FROM messages m
    JOIN threads t ON t.id = m.thread_id
    JOIN ams a ON a.id = t.assignee_am_id
    WHERE m.sent_at >= ${since}
    GROUP BY a.id, a.name
    ORDER BY COUNT(m.id) DESC
    LIMIT 8
  `;
}

export async function getClientPage(id: string, scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && !scope.ids.includes(id))) return null;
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

  const [messages, openThreads, lastInbound, lastOutbound, messages30, drafts, missiveThreads, outbound, taskRequests, aliasRows] = await Promise.all([
    prisma.message.findMany({
      where: { clientId: id, thread: { OR: [{ classification: null }, { classification: "client" }] } },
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
      where: { clientId: id, platform: { in: ["missive", "email", "quo", "slack", "teams", "monday"] } },
      orderBy: { lastActivityAt: "desc" },
      take: 20,
    }),
    prisma.outboundMessage.findMany({
      where: { clientId: id, status: { not: "sent" } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { thread: true },
    }),
    prisma.taskRequest.findMany({
      where: { clientId: id },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { outbound: true },
    }),
    prisma.thread.findMany({
      where: { clientId: id, replyFromAddress: { not: null } },
      select: { replyFromAddress: true },
      distinct: ["replyFromAddress"],
    }),
  ]);

  const replyAliases = [...new Set(aliasRows.flatMap((row) => (row.replyFromAddress ? [row.replyFromAddress] : [])))].sort();
  return { client, messages, openThreads, lastInbound, lastOutbound, messages30, drafts, missiveThreads, outbound, taskRequests, replyAliases };
}

export async function searchMessages(query: string, scope: AccessScope) {
  const q = query.trim();
  if (q.length < 2 || scope.kind === "none") return [];
  return prisma.message.findMany({
    where: {
      ...clientIdWhere(scope),
      thread: { OR: [{ classification: null }, { classification: "client" }] },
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
