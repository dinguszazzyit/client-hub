import Link from "next/link";
import { AnalyticsFilters } from "@/components/analytics-filters";
import { WaitingAge } from "@/components/waiting-age";
import { MissiveBackfill } from "@/components/missive-backfill";
import type { AdminAnalytics } from "@/lib/sla/analytics";
import { formatHoursFromMinutes, formatPercent } from "@/lib/sla/clock";

const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function AdminAnalyticsView({
  data,
  hours,
  range,
  from,
  to,
  amId,
  clientId,
  ams,
  clients,
}: {
  data: AdminAnalytics;
  hours: number;
  range: string;
  from: string;
  to: string;
  amId: string;
  clientId: string;
  ams: { id: string; name: string }[];
  clients: { id: string; name: string }[];
}) {
  const draftTotal = data.drafts.sent + data.drafts.edited + data.drafts.discarded;
  const maxBar = Math.max(1, ...data.weekday.flatMap((day) => [day.inbound, day.outbound]));
  const keptLabel = data.drafts.sent + data.drafts.edited;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-10" data-testid="admin-analytics">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Admins</p>
      <h1 className="mt-1 font-display text-4xl text-ink">How fast we reply</h1>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-[#6f675e]">
        First reply on a Missive or Quo thread, counted in business hours. A reply inside {hours} hours counts as on time, unless that client or account manager has a different window.
      </p>
      <AnalyticsFilters range={range} from={from} to={to} amId={amId} clientId={clientId} ams={ams} clients={clients} />

      <section className="mt-6 grid gap-3.5 md:grid-cols-3">
        <Stat
          label="Replied on time"
          value={formatPercent(data.onTime, data.replies)}
          why={data.replies > 0 ? `${data.onTime} of ${data.replies} first replies landed inside the window.` : "No first replies in this range."}
        />
        <Stat
          label="Typical first reply"
          value={formatHoursFromMinutes(data.medianMinutes)}
          why={
            data.averageMinutes == null
              ? "Median time from the client’s message to our next reply."
              : `Median. The average is ${formatHoursFromMinutes(data.averageMinutes)}, pulled up by a few slow threads.`
          }
        />
        <Stat
          label="Overdue right now"
          value={String(data.overdueNow)}
          why="Still waiting, and already past the reply window. This is right now, not limited to the dates above."
        />
      </section>
      <WaitingAge week={data.waiting7} ten={data.waiting10} />
      <MissiveBackfill />

      <h2 className="mb-1.5 mt-8 font-display text-[26px]">Account managers</h2>
      <p className="mb-3 text-sm text-[#6f675e]">One row per person. Open a name to see only their clients.</p>
      <div className="overflow-hidden rounded-2xl border border-line bg-card">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-[12px] uppercase tracking-wide text-[#6f675e]">
              <th className="px-3.5 py-3 font-medium">Account manager</th>
              <th className="px-3.5 py-3 font-medium">Clients</th>
              <th className="px-3.5 py-3 font-medium">Threads touched</th>
              <th className="px-3.5 py-3 font-medium">Typical first reply</th>
              <th className="px-3.5 py-3 font-medium">On time</th>
              <th className="px-3.5 py-3 font-medium">Waiting now</th>
              <th className="px-3.5 py-3 font-medium">Drafts kept</th>
            </tr>
          </thead>
          <tbody>
            {data.scorecard.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3.5 py-4 text-sm text-[#6f675e]">
                  No account managers match these filters.
                </td>
              </tr>
            ) : (
              data.scorecard.map((row) => (
                <tr key={row.id} className="border-t border-line text-sm">
                  <td className="px-3.5 py-3">
                    <Link href={hrefFor({ range, from, to, am: row.id, client: clientId })} className="font-medium hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-3.5 py-3">{row.clients}</td>
                  <td className="px-3.5 py-3">{row.threadsTouched}</td>
                  <td className="px-3.5 py-3">{formatHoursFromMinutes(row.medianMinutes)}</td>
                  <td className="px-3.5 py-3">{formatPercent(row.onTime, row.replies)}</td>
                  <td className="px-3.5 py-3">{row.waitingNow}</td>
                  <td className="px-3.5 py-3">{formatPercent(row.draftsKept, row.draftsResolved)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_0.8fr]">
        <section className="rounded-2xl border border-line bg-card px-4 py-4">
          <h2 className="font-display text-[26px]">Messages by weekday</h2>
          <p className="mt-1 text-sm text-[#6f675e]">Inbound from clients, and replies we sent. Each pair is one weekday in this range.</p>
          <div className="mt-4 flex items-end gap-4">
            {data.weekday.map((day) => (
              <div key={day.dow} className="flex flex-1 flex-col items-center">
                <div className="flex h-32 w-full items-end gap-1">
                  <div className="flex-1 rounded-t-md bg-[#e7d3b4]" style={{ height: `${Math.round((day.inbound / maxBar) * 100)}%` }} />
                  <div className="flex-1 rounded-t-md bg-moss" style={{ height: `${Math.round((day.outbound / maxBar) * 100)}%` }} />
                </div>
                <span className="mt-1.5 text-[11px] text-[#8a8175]">{DAY[day.dow]}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 flex gap-4 text-xs text-[#6f675e]">
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#e7d3b4] align-middle" />In</span>
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-moss align-middle" />Out</span>
          </p>
        </section>
        <section className="rounded-2xl border border-line bg-card px-4 py-4">
          <h2 className="font-display text-[26px]">Bot drafts</h2>
          <p className="mt-1 text-sm text-[#6f675e]">
            What happened to drafts the bot wrote. {draftTotal} this period.
          </p>
          {draftTotal === 0 ? (
            <p className="mt-4 text-sm text-[#6f675e]">No bot drafts were sent, edited, or discarded in this range.</p>
          ) : (
            <div className="mt-3.5 flex h-7 overflow-hidden rounded-lg text-xs font-semibold text-white">
              {data.drafts.sent > 0 ? <span className="flex items-center justify-center bg-moss" style={{ width: `${(data.drafts.sent / draftTotal) * 100}%` }}>{share(data.drafts.sent, draftTotal) >= 18 ? `${data.drafts.sent} sent` : ""}</span> : null}
              {data.drafts.edited > 0 ? <span className="flex items-center justify-center bg-brass" style={{ width: `${(data.drafts.edited / draftTotal) * 100}%` }}>{share(data.drafts.edited, draftTotal) >= 18 ? `${data.drafts.edited} edited` : ""}</span> : null}
              {data.drafts.discarded > 0 ? <span className="flex items-center justify-center bg-clay" style={{ width: `${(data.drafts.discarded / draftTotal) * 100}%` }}>{share(data.drafts.discarded, draftTotal) >= 18 ? `${data.drafts.discarded} discarded` : ""}</span> : null}
            </div>
          )}
          <p className="mt-4 text-sm text-[#6f675e]">
            {keptLabel} sent as written or changed then sent. {data.drafts.discarded} thrown away.
            {data.drafts.sent + data.drafts.edited + data.drafts.discarded > 0 ? ` Sent ${data.drafts.sent}, edited ${data.drafts.edited}, discarded ${data.drafts.discarded}.` : ""}
          </p>
          <p className="mt-2 text-sm text-[#6f675e]">
            <strong className="text-ink">{data.taskRequests}</strong> task request{data.taskRequests === 1 ? "" : "s"} opened in this range.
          </p>
        </section>
      </div>
    </div>
  );
}

function share(part: number, whole: number) {
  return Math.round((part / whole) * 100);
}

function hrefFor(input: { range: string; from: string; to: string; am: string; client: string }) {
  const params = new URLSearchParams({ range: input.range });
  if (input.range === "custom" && input.from && input.to) {
    params.set("from", input.from);
    params.set("to", input.to);
  }
  if (input.am) params.set("am", input.am);
  if (input.client) params.set("client", input.client);
  return `/admin/analytics?${params.toString()}`;
}

function Stat({ label, value, why }: { label: string; value: string; why: string }) {
  return (
    <article className="rounded-2xl border border-line bg-card px-5 py-4">
      <p className="text-[13px] text-[#6f675e]">{label}</p>
      <p className="mt-1.5 font-display text-4xl leading-none text-ink">{value}</p>
      <p className="mt-1.5 text-[13px] leading-snug text-[#8a8175]">{why}</p>
    </article>
  );
}
