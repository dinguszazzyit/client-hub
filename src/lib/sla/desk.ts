import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AccessScope } from "@/lib/access";
import { formatBusinessWait, type SlaStatus } from "@/lib/sla/clock";
import { ensureSlaSettings, getSlaSettings } from "@/lib/sla/settings";
import { countableClientThread } from "@/lib/triage/marks";

export type WaitingThread = {
  id: string;
  subject: string | null;
  platform: string;
  clientId: string;
  clientName: string;
  elapsed: number;
  slaMinutes: number;
  status: SlaStatus;
  waitLabel: string;
};

export type ReplyDesk = {
  waiting: number;
  dueSoon: number;
  overdue: number;
  waiting7: number;
  waiting10: number;
  oldest: { waitLabel: string; clientName: string; subject: string | null } | null;
  threads: WaitingThread[];
  weekMessages: number;
  botDrafts: number;
  settings: Awaited<ReturnType<typeof getSlaSettings>>;
};

function scopeSql(column: Prisma.Sql, scope: AccessScope) {
  if (scope.kind === "all") return Prisma.empty;
  const ids = scope.kind === "clients" ? scope.ids : [];
  if (ids.length === 0) return Prisma.sql`AND ${column} = '__no_client__'`;
  return Prisma.sql`AND ${column} IN (${Prisma.join(ids)})`;
}

export async function getReplyDesk(scope: AccessScope): Promise<ReplyDesk> {
  await ensureSlaSettings();
  const settings = await getSlaSettings();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const clientScope = scopeSql(Prisma.sql`c.id`, scope);
  const messageScope = scopeSql(Prisma.sql`m.client_id`, scope);
  const outboundScope = scopeSql(Prisma.sql`o.client_id`, scope);

  const [rows, counts, week, drafts] = await Promise.all([
    prisma.$queryRaw<
      {
        id: string;
        subject: string | null;
        platform: string;
        clientId: string;
        clientName: string;
        elapsed: number;
        slaMinutes: number;
        dayMinutes: number;
        status: SlaStatus;
      }[]
    >`
      WITH settings AS (
        SELECT hours, near_breach_percent, business_days, start_minute, end_minute, timezone
        FROM sla_settings
        WHERE id = 'studio'
      ),
      waiting AS (
        SELECT
          t.id,
          t.subject,
          t.platform,
          c.id AS "clientId",
          c.name AS "clientName",
          business_minutes(
            t.last_inbound_at AT TIME ZONE 'UTC',
            NOW(),
            s.timezone,
            s.business_days,
            s.start_minute,
            s.end_minute
          )::int AS elapsed,
          (
            COALESCE(
              (SELECT o.hours FROM sla_overrides o WHERE o.client_id = c.id),
              (
                SELECT MIN(o.hours)
                FROM client_ams ca
                JOIN sla_overrides o ON o.am_id = ca.am_id
                WHERE ca.client_id = c.id
              ),
              s.hours
            ) * 60
          )::int AS "slaMinutes",
          s.near_breach_percent AS "nearBreachPercent",
          (s.end_minute - s.start_minute)::int AS "dayMinutes"
        FROM threads t
        JOIN clients c ON c.id = t.client_id
        CROSS JOIN settings s
        WHERE t.needs_reply = true
          AND t.status = 'open'
          AND ${countableClientThread("t")}
          AND t.last_inbound_at IS NOT NULL
          ${clientScope}
      )
      SELECT
        id,
        subject,
        platform,
        "clientId",
        "clientName",
        elapsed,
        "slaMinutes",
        "dayMinutes",
        CASE
          WHEN elapsed >= "slaMinutes" THEN 'overdue'
          WHEN elapsed * 100 >= "slaMinutes" * "nearBreachPercent" THEN 'due_soon'
          ELSE 'on_time'
        END AS status
      FROM waiting
      ORDER BY
        CASE
          WHEN elapsed >= "slaMinutes" THEN 0
          WHEN elapsed * 100 >= "slaMinutes" * "nearBreachPercent" THEN 1
          ELSE 2
        END,
        elapsed DESC,
        "clientName" ASC
      LIMIT 300
    `,
    prisma.$queryRaw<{ waiting: number; dueSoon: number; overdue: number; waiting7: number; waiting10: number; oldestElapsed: number | null }[]>`
      WITH settings AS (
        SELECT hours, near_breach_percent, business_days, start_minute, end_minute, timezone
        FROM sla_settings WHERE id = 'studio'
      ),
      waiting AS (
        SELECT
          business_minutes(
            t.last_inbound_at AT TIME ZONE 'UTC',
            NOW(),
            s.timezone,
            s.business_days,
            s.start_minute,
            s.end_minute
          )::int AS elapsed,
          (
            COALESCE(
              (SELECT o.hours FROM sla_overrides o WHERE o.client_id = c.id),
              (
                SELECT MIN(o.hours) FROM client_ams ca
                JOIN sla_overrides o ON o.am_id = ca.am_id
                WHERE ca.client_id = c.id
              ),
              s.hours
            ) * 60
          )::int AS sla_minutes,
          s.near_breach_percent,
          t.last_inbound_at AS inbound_at
        FROM threads t
        JOIN clients c ON c.id = t.client_id
        CROSS JOIN settings s
        WHERE t.needs_reply = true
          AND t.status = 'open'
          AND ${countableClientThread("t")}
          AND t.last_inbound_at IS NOT NULL
          ${clientScope}
      )
      SELECT
        COUNT(*)::int AS waiting,
        COUNT(*) FILTER (WHERE elapsed < sla_minutes AND elapsed * 100 >= sla_minutes * near_breach_percent)::int AS "dueSoon",
        COUNT(*) FILTER (WHERE elapsed >= sla_minutes)::int AS overdue,
        COUNT(*) FILTER (WHERE (inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '7 days')::int AS "waiting7",
        COUNT(*) FILTER (WHERE (inbound_at AT TIME ZONE 'UTC') <= NOW() - INTERVAL '10 days')::int AS "waiting10",
        MAX(elapsed)::int AS "oldestElapsed"
      FROM waiting
    `,
    prisma.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS count
      FROM messages m
      JOIN threads t ON t.id = m.thread_id
      WHERE m.platform IN ('missive', 'quo')
        AND (m.sent_at AT TIME ZONE 'UTC') >= ${weekAgo}
        AND ${countableClientThread("t")}
        ${messageScope}
    `,
    prisma.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS count
      FROM outbound_messages o
      WHERE o.source = 'bot' AND o.status = 'draft'
        AND NOT EXISTS (SELECT 1 FROM thread_marks tm WHERE tm.thread_id = o.thread_id)
        ${outboundScope}
    `,
  ]);

  const dayMinutes = Math.max(1, settings.endMinute - settings.startMinute);
  const threads: WaitingThread[] = rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    platform: row.platform,
    clientId: row.clientId,
    clientName: row.clientName,
    elapsed: Number(row.elapsed),
    slaMinutes: Number(row.slaMinutes),
    status: row.status,
    waitLabel: formatBusinessWait(Number(row.elapsed), dayMinutes),
  }));
  const oldestRow = [...threads].sort((a, b) => b.elapsed - a.elapsed)[0] ?? null;
  const summary = counts[0];

  return {
    waiting: Number(summary?.waiting ?? 0),
    dueSoon: Number(summary?.dueSoon ?? 0),
    overdue: Number(summary?.overdue ?? 0),
    waiting7: Number(summary?.waiting7 ?? 0),
    waiting10: Number(summary?.waiting10 ?? 0),
    oldest: oldestRow
      ? { waitLabel: oldestRow.waitLabel, clientName: oldestRow.clientName, subject: oldestRow.subject }
      : null,
    threads,
    weekMessages: Number(week[0]?.count ?? 0),
    botDrafts: Number(drafts[0]?.count ?? 0),
    settings,
  };
}
