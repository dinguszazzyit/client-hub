import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ensureSlaSettings } from "@/lib/sla/settings";
import { countableClientThread } from "@/lib/triage/marks";

export type AnalyticsFilters = {
  from: Date;
  to: Date;
  clientId: string | null;
  amId: string | null;
};

export type AdminAnalytics = {
  replies: number;
  onTime: number;
  medianMinutes: number | null;
  averageMinutes: number | null;
  overdueNow: number;
  waiting7: number;
  waiting10: number;
  weekday: { dow: number; inbound: number; outbound: number }[];
  businessDays: number[];
  drafts: { sent: number; edited: number; discarded: number };
  taskRequests: number;
  scorecard: {
    id: string;
    name: string;
    clients: number;
    threadsTouched: number;
    medianMinutes: number | null;
    onTime: number;
    replies: number;
    waitingNow: number;
    draftsKept: number;
    draftsResolved: number;
  }[];
};

function clientSql(column: Prisma.Sql, clientId: string | null) {
  if (!clientId) return Prisma.empty;
  return Prisma.sql`AND ${column} = ${clientId}`;
}

function amSql(clientColumn: Prisma.Sql, amId: string | null) {
  if (!amId) return Prisma.empty;
  return Prisma.sql`AND EXISTS (
    SELECT 1 FROM client_ams ca
    WHERE ca.client_id = ${clientColumn} AND ca.am_id = ${amId}
  )`;
}

function measured(filters: AnalyticsFilters) {
  return Prisma.sql`
    WITH settings AS (
      SELECT hours, near_breach_percent, business_days, start_minute, end_minute, timezone
      FROM sla_settings WHERE id = 'studio'
    ),
    ordered AS (
      SELECT
        m.id,
        m.thread_id,
        m.client_id,
        m.direction,
        m.sent_at,
        LAG(m.direction) OVER (PARTITION BY m.thread_id ORDER BY m.sent_at, m.id) AS prev_direction
      FROM messages m
      JOIN threads t ON t.id = m.thread_id
      WHERE m.platform IN ('missive', 'quo')
        AND m.client_id IS NOT NULL
        AND ${countableClientThread("t")}
        ${clientSql(Prisma.sql`m.client_id`, filters.clientId)}
        ${amSql(Prisma.sql`m.client_id`, filters.amId)}
    ),
    starts AS (
      SELECT * FROM ordered
      WHERE direction = 'inbound'
        AND (prev_direction IS NULL OR prev_direction <> 'inbound')
    ),
    pairs AS (
      SELECT
        s.client_id,
        s.sent_at AS inbound_at,
        (
          SELECT MIN(o.sent_at)
          FROM messages o
          WHERE o.thread_id = s.thread_id
            AND o.direction = 'outbound'
            AND o.platform IN ('missive', 'quo')
            AND o.sent_at > s.sent_at
        ) AS replied_at
      FROM starts s
    ),
    measured AS (
      SELECT
        p.client_id,
        business_minutes(
          p.inbound_at AT TIME ZONE 'UTC',
          p.replied_at AT TIME ZONE 'UTC',
          s.timezone,
          s.business_days,
          s.start_minute,
          s.end_minute
        )::int AS elapsed,
        (
          COALESCE(
            (SELECT ov.hours FROM sla_overrides ov WHERE ov.client_id = p.client_id),
            (
              SELECT MIN(ov.hours)
              FROM client_ams ca
              JOIN sla_overrides ov ON ov.am_id = ca.am_id
              WHERE ca.client_id = p.client_id
            ),
            s.hours
          ) * 60
        )::int AS sla_minutes
      FROM pairs p
      CROSS JOIN settings s
      WHERE p.replied_at IS NOT NULL
        AND (p.replied_at AT TIME ZONE 'UTC') >= ${filters.from}
        AND (p.replied_at AT TIME ZONE 'UTC') < ${filters.to}
    )
  `;
}

export async function getAdminAnalytics(filters: AnalyticsFilters): Promise<AdminAnalytics> {
  await ensureSlaSettings();
  const [headline, overdue, days, weekday, drafts, tasks, scorecard] = await Promise.all([
    prisma.$queryRaw<{ replies: number; onTime: number; median: number | null; average: number | null }[]>`
      ${measured(filters)}
      SELECT
        COUNT(*)::int AS replies,
        COUNT(*) FILTER (WHERE elapsed <= sla_minutes)::int AS "onTime",
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY elapsed) AS median,
        AVG(elapsed)::float AS average
      FROM measured
    `,
    prisma.$queryRaw<{ overdue: number; waiting7: number; waiting10: number }[]>`
      WITH settings AS (
        SELECT hours, near_breach_percent, business_days, start_minute, end_minute, timezone
        FROM sla_settings WHERE id = 'studio'
      )
      SELECT
        COUNT(*) FILTER (
          WHERE business_minutes(
            t.last_inbound_at AT TIME ZONE 'UTC',
            NOW(),
            s.timezone,
            s.business_days,
            s.start_minute,
            s.end_minute
          ) >= (
            COALESCE(
              (SELECT ov.hours FROM sla_overrides ov WHERE ov.client_id = c.id),
              (
                SELECT MIN(ov.hours) FROM client_ams ca
                JOIN sla_overrides ov ON ov.am_id = ca.am_id
                WHERE ca.client_id = c.id
              ),
              s.hours
            ) * 60
          )
        )::int AS overdue,
        COUNT(*) FILTER (WHERE (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '7 days')::int AS "waiting7",
        COUNT(*) FILTER (WHERE (t.last_inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '10 days')::int AS "waiting10"
      FROM threads t
      JOIN clients c ON c.id = t.client_id
      CROSS JOIN settings s
      WHERE t.needs_reply = true
        AND t.status = 'open'
        AND ${countableClientThread("t")}
        AND t.last_inbound_at IS NOT NULL
        ${clientSql(Prisma.sql`c.id`, filters.clientId)}
        ${amSql(Prisma.sql`c.id`, filters.amId)}
    `,
    prisma.slaSettings.findUniqueOrThrow({ where: { id: "studio" }, select: { businessDays: true } }),
    prisma.$queryRaw<{ dow: number; direction: string; count: number }[]>`
      SELECT
        EXTRACT(ISODOW FROM (m.sent_at AT TIME ZONE 'UTC') AT TIME ZONE s.timezone)::int AS dow,
        m.direction,
        COUNT(*)::int AS count
      FROM messages m
      JOIN threads t ON t.id = m.thread_id
      CROSS JOIN sla_settings s
      WHERE s.id = 'studio'
        AND m.platform IN ('missive', 'quo')
        AND m.client_id IS NOT NULL
        AND ${countableClientThread("t")}
        AND (m.sent_at AT TIME ZONE 'UTC') >= ${filters.from}
        AND (m.sent_at AT TIME ZONE 'UTC') < ${filters.to}
        ${clientSql(Prisma.sql`m.client_id`, filters.clientId)}
        ${amSql(Prisma.sql`m.client_id`, filters.amId)}
      GROUP BY 1, 2
    `,
    prisma.$queryRaw<{ sent: number; edited: number; discarded: number }[]>`
      SELECT
        COUNT(*) FILTER (
          WHERE o.status IN ('sent', 'approved', 'sending')
            AND (o.original_body IS NULL OR btrim(o.body) = btrim(o.original_body))
        )::int AS sent,
        COUNT(*) FILTER (
          WHERE o.status IN ('sent', 'approved', 'sending')
            AND o.original_body IS NOT NULL
            AND btrim(o.body) IS DISTINCT FROM btrim(o.original_body)
        )::int AS edited,
        COUNT(*) FILTER (WHERE o.status = 'discarded')::int AS discarded
      FROM outbound_messages o
      WHERE o.source = 'bot'
        AND NOT EXISTS (SELECT 1 FROM thread_marks tm WHERE tm.thread_id = o.thread_id)
        AND (COALESCE(o.sent_at, o.approved_at, o.updated_at) AT TIME ZONE 'UTC') >= ${filters.from}
        AND (COALESCE(o.sent_at, o.approved_at, o.updated_at) AT TIME ZONE 'UTC') < ${filters.to}
        ${clientSql(Prisma.sql`o.client_id`, filters.clientId)}
        ${amSql(Prisma.sql`o.client_id`, filters.amId)}
    `,
    prisma.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS count
      FROM task_requests tr
      WHERE (tr.created_at AT TIME ZONE 'UTC') >= ${filters.from}
        AND (tr.created_at AT TIME ZONE 'UTC') < ${filters.to}
        ${clientSql(Prisma.sql`tr.client_id`, filters.clientId)}
        ${amSql(Prisma.sql`tr.client_id`, filters.amId)}
    `,
    prisma.$queryRaw<
      {
        id: string;
        name: string;
        clients: number;
        threadsTouched: number;
        median: number | null;
        onTime: number;
        replies: number;
        waitingNow: number;
        kept: number;
        resolved: number;
      }[]
    >`
      WITH settings AS (
        SELECT hours, business_days, start_minute, end_minute, timezone
        FROM sla_settings WHERE id = 'studio'
      ),
      am_clients AS (
        SELECT ca.am_id, ca.client_id
        FROM client_ams ca
        WHERE 1 = 1
          ${clientSql(Prisma.sql`ca.client_id`, filters.clientId)}
          ${filters.amId ? Prisma.sql`AND ca.am_id = ${filters.amId}` : Prisma.empty}
      ),
      ordered AS (
        SELECT
          m.id,
          m.thread_id,
          m.client_id,
          m.direction,
          m.sent_at,
          LAG(m.direction) OVER (PARTITION BY m.thread_id ORDER BY m.sent_at, m.id) AS prev_direction
        FROM messages m
        JOIN threads t ON t.id = m.thread_id
        WHERE m.platform IN ('missive', 'quo')
          AND m.client_id IS NOT NULL
          AND ${countableClientThread("t")}
          AND m.client_id IN (SELECT client_id FROM am_clients)
      ),
      starts AS (
        SELECT * FROM ordered
        WHERE direction = 'inbound' AND (prev_direction IS NULL OR prev_direction <> 'inbound')
      ),
      pairs AS (
        SELECT
          s.client_id,
          s.thread_id,
          s.sent_at AS inbound_at,
          (
            SELECT MIN(o.sent_at) FROM messages o
            WHERE o.thread_id = s.thread_id
              AND o.direction = 'outbound'
              AND o.platform IN ('missive', 'quo')
              AND o.sent_at > s.sent_at
          ) AS replied_at
        FROM starts s
      ),
      measured AS (
        SELECT
          ac.am_id,
          business_minutes(
            p.inbound_at AT TIME ZONE 'UTC',
            p.replied_at AT TIME ZONE 'UTC',
            s.timezone, s.business_days, s.start_minute, s.end_minute
          )::int AS elapsed,
          (
            COALESCE(
              (SELECT ov.hours FROM sla_overrides ov WHERE ov.client_id = p.client_id),
              (
                SELECT MIN(ov.hours) FROM client_ams ca
                JOIN sla_overrides ov ON ov.am_id = ca.am_id
                WHERE ca.client_id = p.client_id
              ),
              s.hours
            ) * 60
          )::int AS sla_minutes
        FROM pairs p
        JOIN am_clients ac ON ac.client_id = p.client_id
        CROSS JOIN settings s
        WHERE p.replied_at IS NOT NULL
          AND (p.replied_at AT TIME ZONE 'UTC') >= ${filters.from}
          AND (p.replied_at AT TIME ZONE 'UTC') < ${filters.to}
      ),
      reply_stats AS (
        SELECT
          am_id,
          COUNT(*)::int AS replies,
          COUNT(*) FILTER (WHERE elapsed <= sla_minutes)::int AS on_time,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY elapsed) AS median
        FROM measured
        GROUP BY am_id
      ),
      touched AS (
        SELECT ac.am_id, COUNT(DISTINCT m.thread_id)::int AS threads
        FROM messages m
        JOIN am_clients ac ON ac.client_id = m.client_id
        WHERE m.platform IN ('missive', 'quo')
          AND (m.sent_at AT TIME ZONE 'UTC') >= ${filters.from}
          AND (m.sent_at AT TIME ZONE 'UTC') < ${filters.to}
          AND NOT EXISTS (SELECT 1 FROM thread_marks tm WHERE tm.thread_id = m.thread_id)
        GROUP BY ac.am_id
      ),
      waiting AS (
        SELECT ac.am_id, COUNT(DISTINCT t.id)::int AS waiting
        FROM threads t
        JOIN am_clients ac ON ac.client_id = t.client_id
        WHERE t.needs_reply = true
          AND t.status = 'open'
          AND ${countableClientThread("t")}
        GROUP BY ac.am_id
      ),
      drafts AS (
        SELECT
          ac.am_id,
          COUNT(*) FILTER (
            WHERE o.status IN ('sent', 'approved', 'sending')
          )::int AS kept,
          COUNT(*) FILTER (
            WHERE o.status IN ('sent', 'approved', 'sending', 'discarded')
          )::int AS resolved
        FROM outbound_messages o
        JOIN am_clients ac ON ac.client_id = o.client_id
        WHERE o.source = 'bot'
          AND NOT EXISTS (SELECT 1 FROM thread_marks tm WHERE tm.thread_id = o.thread_id)
          AND (COALESCE(o.sent_at, o.approved_at, o.updated_at) AT TIME ZONE 'UTC') >= ${filters.from}
          AND (COALESCE(o.sent_at, o.approved_at, o.updated_at) AT TIME ZONE 'UTC') < ${filters.to}
        GROUP BY ac.am_id
      )
      SELECT
        a.id,
        a.name,
        COUNT(DISTINCT ac.client_id)::int AS clients,
        COALESCE(MAX(touched.threads), 0)::int AS "threadsTouched",
        MAX(reply_stats.median) AS median,
        COALESCE(MAX(reply_stats.on_time), 0)::int AS "onTime",
        COALESCE(MAX(reply_stats.replies), 0)::int AS replies,
        COALESCE(MAX(waiting.waiting), 0)::int AS "waitingNow",
        COALESCE(MAX(drafts.kept), 0)::int AS kept,
        COALESCE(MAX(drafts.resolved), 0)::int AS resolved
      FROM ams a
      JOIN am_clients ac ON ac.am_id = a.id
      LEFT JOIN reply_stats ON reply_stats.am_id = a.id
      LEFT JOIN touched ON touched.am_id = a.id
      LEFT JOIN waiting ON waiting.am_id = a.id
      LEFT JOIN drafts ON drafts.am_id = a.id
      GROUP BY a.id, a.name
      ORDER BY a.name ASC
    `,
  ]);

  const byDay = new Map<number, { inbound: number; outbound: number }>();
  for (const day of days.businessDays) byDay.set(day, { inbound: 0, outbound: 0 });
  for (const row of weekday) {
    const dow = Number(row.dow);
    if (!byDay.has(dow)) continue;
    const bucket = byDay.get(dow)!;
    if (row.direction === "inbound") bucket.inbound = Number(row.count);
    if (row.direction === "outbound") bucket.outbound = Number(row.count);
  }
  const head = headline[0];
  const draft = drafts[0];

  return {
    replies: Number(head?.replies ?? 0),
    onTime: Number(head?.onTime ?? 0),
    medianMinutes: head?.median == null ? null : Number(head.median),
    averageMinutes: head?.average == null ? null : Number(head.average),
    overdueNow: Number(overdue[0]?.overdue ?? 0),
    waiting7: Number(overdue[0]?.waiting7 ?? 0),
    waiting10: Number(overdue[0]?.waiting10 ?? 0),
    weekday: [...byDay.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([dow, counts]) => ({ dow, inbound: counts.inbound, outbound: counts.outbound })),
    businessDays: [...days.businessDays],
    drafts: {
      sent: Number(draft?.sent ?? 0),
      edited: Number(draft?.edited ?? 0),
      discarded: Number(draft?.discarded ?? 0),
    },
    taskRequests: Number(tasks[0]?.count ?? 0),
    scorecard: scorecard.map((row) => ({
      id: row.id,
      name: row.name,
      clients: Number(row.clients),
      threadsTouched: Number(row.threadsTouched),
      medianMinutes: row.median == null ? null : Number(row.median),
      onTime: Number(row.onTime),
      replies: Number(row.replies),
      waitingNow: Number(row.waitingNow),
      draftsKept: Number(row.kept),
      draftsResolved: Number(row.resolved),
    })),
  };
}
