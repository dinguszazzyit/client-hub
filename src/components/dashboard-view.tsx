import Link from "next/link";
import { platformLabel } from "@/lib/constants";
import { formatPair } from "@/lib/format";

type Awaiting = {
  id: string;
  platform: string;
  subject: string | null;
  lastInboundAt: Date | null;
  client: { id: string; name: string } | null;
  assignee: { name: string } | null;
};

export function DashboardView({
  clientCount,
  messageCount,
  awaitingCount,
  awaiting,
  byClient,
  byAm,
  sampleCount,
}: {
  clientCount: number;
  messageCount: number;
  awaitingCount: number;
  awaiting: Awaiting[];
  byClient: { id: string; name: string; count: number }[];
  byAm: { id: string; name: string; count: number }[];
  sampleCount: number;
}) {
  const oldest = awaiting[0];
  const oldestWhen = formatPair(oldest?.lastInboundAt);
  const maxClient = Math.max(1, ...byClient.map((row) => row.count));
  const maxAm = Math.max(1, ...byAm.map((row) => row.count));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8" data-testid="dashboard">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Desk</p>
      <h1 className="mt-1 font-display text-4xl text-ink">What needs an answer</h1>
      <p className="mt-2 max-w-2xl text-sm text-[#6f675e]">
        Volume for the last 30 days, threads still waiting on us, and the oldest inbound with no reply.
        {sampleCount > 0 ? " Counts include labeled sample messages." : ""}
      </p>

      <section className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Active clients" value={String(clientCount)} />
        <Stat label="Messages, 30 days" value={String(messageCount)} />
        <Stat label="Awaiting reply" value={String(awaitingCount)} />
        <Stat
          label="Oldest unanswered"
          value={oldest?.client?.name || "None"}
          detail={oldest ? `${oldestWhen.relative} · ${oldest.subject || "Untitled"}` : "Every open thread has a reply"}
        />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <Bars title="Volume by client" rows={byClient} max={maxClient} href={(id) => `/clients/${id}`} />
        <Bars title="Volume by AM" rows={byAm} max={maxAm} />
      </section>

      <section className="mt-6 overflow-hidden rounded-2xl border border-line bg-card shadow-card">
        <div className="flex items-baseline justify-between px-4 py-3">
          <h2 className="font-display text-2xl">Threads awaiting reply</h2>
          <span className="text-xs text-[#6f675e]">Oldest first</span>
        </div>
        {awaiting.length === 0 ? (
          <p className="px-4 pb-5 text-sm text-[#6f675e]">Nothing is waiting on a reply.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-y border-line text-[11px] uppercase tracking-wide text-[#6f675e]">
                <tr>
                  <th className="px-4 py-2 font-medium">Client</th>
                  <th className="px-4 py-2 font-medium">Thread</th>
                  <th className="px-4 py-2 font-medium">Waiting since</th>
                  <th className="px-4 py-2 font-medium">AM</th>
                  <th className="px-4 py-2 font-medium">Platform</th>
                </tr>
              </thead>
              <tbody>
                {awaiting.map((thread, index) => {
                  const when = formatPair(thread.lastInboundAt);
                  return (
                    <tr key={thread.id} className={index === 0 ? "bg-[#f8efdc]" : "border-t border-line"}>
                      <td className="px-4 py-3">
                        {thread.client ? (
                          <Link href={`/clients/${thread.client.id}`} className="font-medium hover:underline">
                            {thread.client.name}
                          </Link>
                        ) : (
                          "Unassigned"
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#3c372f]">{thread.subject || "Untitled thread"}</td>
                      <td className="px-4 py-3 text-[#6f675e]" title={when.absolute}>
                        {when.relative}
                      </td>
                      <td className="px-4 py-3">{thread.assignee?.name || "—"}</td>
                      <td className="px-4 py-3">{platformLabel(thread.platform)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <article className="rounded-2xl border border-line bg-card px-4 py-3 shadow-card">
      <p className="text-[11px] uppercase tracking-[0.14em] text-[#6f675e]">{label}</p>
      <p className="mt-2 truncate font-display text-3xl leading-none text-ink">{value}</p>
      {detail ? <p className="mt-2 line-clamp-2 text-xs text-[#6f675e]">{detail}</p> : null}
    </article>
  );
}

function Bars({
  title,
  rows,
  max,
  href,
}: {
  title: string;
  rows: { id: string; name: string; count: number }[];
  max: number;
  href?: (id: string) => string;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="font-display text-2xl">{title}</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm text-[#6f675e]">No messages in the last 30 days.</p> : null}
      <ul className="mt-4 space-y-3">
        {rows.map((row) => (
          <li key={row.id}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              {href ? (
                <Link href={href(row.id)} className="truncate font-medium hover:underline">
                  {row.name}
                </Link>
              ) : (
                <span className="truncate font-medium">{row.name}</span>
              )}
              <span className="text-[#6f675e]">{row.count}</span>
            </div>
            <div className="h-2 rounded-full bg-[#efe6da]">
              <div className="h-2 rounded-full bg-moss" style={{ width: `${Math.max(6, (row.count / max) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
