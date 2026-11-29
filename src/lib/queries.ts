import { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { revalidateSidebar, SIDEBAR_CACHE_TAG } from "@/lib/sidebar-cache";
import { clientIdWhere, clientWhere, type AccessScope } from "@/lib/access";
import { channelTokens, type SidebarClient } from "@/lib/filters";
import { countableClientThread } from "@/lib/triage/marks";

export { revalidateSidebar, SIDEBAR_CACHE_TAG } from "@/lib/sidebar-cache";

function scopeKey(scope: AccessScope) {
  if (scope.kind === "all") return "all";
  if (scope.kind === "none") return "none";
  return `clients:${[...scope.ids].sort().join(",")}`;
}

export function loadSidebar(userEmail: string, scope: AccessScope): Promise<SidebarClient[]> {
  if (process.env.VITEST) return loadSidebarFresh(userEmail, scope);
  return unstable_cache(() => loadSidebarFresh(userEmail, scope), ["sidebar-counts", userEmail, scopeKey(scope)], {
    revalidate: 45,
    tags: [SIDEBAR_CACHE_TAG],
  })();
}

async function loadSidebarFresh(userEmail: string, scope: AccessScope): Promise<SidebarClient[]> {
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
    waitingByClient(scope),
    unreadThreadCounts(userEmail, scope),
    prisma.message.groupBy({
      by: ["clientId"],
      where: scoped,
      _count: { _all: true },
    }),
  ]);

  const replies = new Map(replyCounts.map((row) => [row.clientId, row.waiting]));
  const waiting7 = new Map(replyCounts.map((row) => [row.clientId, row.waiting7]));
  const waiting10 = new Map(replyCounts.map((row) => [row.clientId, row.waiting10]));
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
      waiting7: waiting7.get(client.id) ?? 0,
      waiting10: waiting10.get(client.id) ?? 0,
      unreadCount: unreadCounts.get(client.id) ?? 0,
      unread: (unreadCounts.get(client.id) ?? 0) > 0,
      hasMessages: (messagesByClient.get(client.id) ?? 0) > 0,
    };
  });
}

async function waitingByClient(scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && scope.ids.length === 0)) return [];
  const scopeSql =
    scope.kind === "clients" ? Prisma.sql`AND t.client_id IN (${Prisma.join(scope.ids)})` : Prisma.empty;
  return prisma.$queryRaw<{ clientId: string; waiting: number; waiting7: number; waiting10: number }[]>`
    SELECT
      t.client_id AS "clientId",
      COUNT(*)::int AS waiting,
      COUNT(*) FILTER (
        WHERE t.last_inbound_at IS NOT NULL
          AND (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '7 days'
      )::int AS "waiting7",
      COUNT(*) FILTER (
        WHERE t.last_inbound_at IS NOT NULL
          AND (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '10 days'
      )::int AS "waiting10"
    FROM threads t
    WHERE t.needs_reply = true
      AND t.status = 'open'
      AND t.client_id IS NOT NULL
      AND ${countableClientThread("t")}
      ${scopeSql}
    GROUP BY t.client_id
  `;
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
      AND ${countableClientThread("t")}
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
  revalidateSidebar();
}

export async function markClientRead(userEmail: string, clientId: string) {
  await prisma.readState.upsert({
    where: { userEmail_clientId: { userEmail, clientId } },
    create: { userEmail, clientId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });
}

export async function hasSampleMessages(scope: AccessScope) {
  const row = await prisma.message.findFirst({
    where: { sample: true, ...clientIdWhere(scope) },
    select: { id: true },
  });
  return Boolean(row);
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
    prisma.thread.count({ where: { clientId: id, status: "open", mark: { is: null }, OR: [{ classification: null }, { classification: "client" }] } }),
    prisma.message.findFirst({
      where: { clientId: id, direction: "inbound" },
      orderBy: { sentAt: "desc" },
    }),
    prisma.message.findFirst({
      where: { clientId: id, direction: "outbound" },
      orderBy: { sentAt: "desc" },
    }),
    prisma.message.count({
      where: {
        clientId: id,
        sentAt: { gte: since },
        thread: { mark: { is: null }, OR: [{ classification: null }, { classification: "client" }] },
      },
    }),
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
