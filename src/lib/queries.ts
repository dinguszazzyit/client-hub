import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { revalidateSidebar, SIDEBAR_CACHE_TAG } from "@/lib/sidebar-cache";
import { clientIdWhere, clientWhere, type AccessScope } from "@/lib/access";
import { channelTokens, type SidebarClient, type ThreadFilter } from "@/lib/filters";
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

/** Open client threads still waiting on us. Shared by the sidebar badge and the waiting lists. */
const WAITING_MATCH = Prisma.sql`
  t.needs_reply = true
  AND t.status = 'open'
  AND t.client_id IS NOT NULL
  AND ${countableClientThread("t")}
`;

const WAITING_7 = Prisma.sql`
  t.last_inbound_at IS NOT NULL
  AND (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '7 days'
`;

const WAITING_10 = Prisma.sql`
  t.last_inbound_at IS NOT NULL
  AND (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '10 days'
`;

/** Requires the `thread_reads r` join. Shared by the unread badge and the unread list. */
const UNREAD_MATCH = Prisma.sql`
  t.client_id IS NOT NULL
  AND ${countableClientThread("t")}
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
`;

function readJoin(userEmail: string) {
  return Prisma.sql`LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_email = ${userEmail}`;
}

async function waitingByClient(scope: AccessScope) {
  if (scope.kind === "none" || (scope.kind === "clients" && scope.ids.length === 0)) return [];
  const scopeSql =
    scope.kind === "clients" ? Prisma.sql`AND t.client_id IN (${Prisma.join(scope.ids)})` : Prisma.empty;
  return prisma.$queryRaw<{ clientId: string; waiting: number; waiting7: number; waiting10: number }[]>`
    SELECT
      t.client_id AS "clientId",
      COUNT(*)::int AS waiting,
      COUNT(*) FILTER (WHERE ${WAITING_7})::int AS "waiting7",
      COUNT(*) FILTER (WHERE ${WAITING_10})::int AS "waiting10"
    FROM threads t
    WHERE ${WAITING_MATCH}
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
    ${readJoin(userEmail)}
    WHERE ${UNREAD_MATCH}
      ${scopeSql}
    GROUP BY t.client_id
  `;
}

async function threadsInOrder(ids: string[]) {
  if (ids.length === 0) return [];
  const found = await prisma.thread.findMany({ where: { id: { in: ids } } });
  const rank = new Map(ids.map((id, index) => [id, index]));
  return found.sort((left, right) => (rank.get(left.id) ?? 0) - (rank.get(right.id) ?? 0));
}

/** One client's threads for a sidebar badge. The WHERE clause is the badge definition, so the length matches the count. */
export async function listFilteredThreads(clientId: string, filter: ThreadFilter, userEmail: string) {
  if (filter === "unread") {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id
      FROM threads t
      ${readJoin(userEmail)}
      WHERE t.client_id = ${clientId}
        AND ${UNREAD_MATCH}
      ORDER BY t.last_activity_at DESC NULLS LAST, t.id ASC
    `;
    return threadsInOrder(rows.map((row) => row.id));
  }

  const age =
    filter === "waiting7" ? Prisma.sql`AND ${WAITING_7}` : filter === "waiting10" ? Prisma.sql`AND ${WAITING_10}` : Prisma.empty;
  // needs_reply plus last_inbound_at is the leading edge of threads_needs_reply_last_inbound_at_idx.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT t.id
    FROM threads t
    WHERE t.client_id = ${clientId}
      AND ${WAITING_MATCH}
      ${age}
    ORDER BY t.last_inbound_at ASC NULLS LAST, t.id ASC
  `;
  return threadsInOrder(rows.map((row) => row.id));
}

export async function markThreadRead(userEmail: string, threadId: string, amId?: string | null) {
  await markThreadsRead(userEmail, [threadId], amId);
}

/** One INSERT … ON CONFLICT for the whole set. Opening a client does not call this. */
export async function markThreadsRead(userEmail: string, threadIds: string[], amId?: string | null) {
  const ids = [...new Set(threadIds)];
  if (ids.length === 0) return;
  const now = new Date();
  const rows = ids.map((threadId) => Prisma.sql`(${randomUUID()}, ${userEmail}, ${amId ?? null}, ${threadId}, ${now})`);
  await prisma.$executeRaw`
    INSERT INTO thread_reads (id, user_email, am_id, thread_id, last_read_at)
    VALUES ${Prisma.join(rows)}
    ON CONFLICT (user_email, thread_id)
    DO UPDATE SET last_read_at = EXCLUDED.last_read_at, am_id = EXCLUDED.am_id
  `;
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

export async function getClientPage(
  id: string,
  scope: AccessScope,
  view?: { filter?: ThreadFilter | null; userEmail?: string },
) {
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

  const listedThreads =
    view?.filter && view.userEmail
      ? listFilteredThreads(id, view.filter, view.userEmail)
      : prisma.thread.findMany({
          where: { clientId: id, platform: { in: ["missive", "email", "quo", "slack", "teams", "monday"] } },
          orderBy: { lastActivityAt: "desc" },
          take: 20,
        });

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
    listedThreads,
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
