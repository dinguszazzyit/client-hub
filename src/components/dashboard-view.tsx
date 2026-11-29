import Link from "next/link";
import { MarkThread } from "@/components/mark-thread";
import { WaitingAge } from "@/components/waiting-age";
import type { ReplyDesk } from "@/lib/sla/desk";
import { clockSummary, type SlaStatus } from "@/lib/sla/clock";

const pill: Record<SlaStatus, string> = {
  on_time: "bg-[#e5f2ef] text-moss",
  due_soon: "bg-[#f8efdc] text-[#8a5a16]",
  overdue: "bg-[#f6e4e0] text-clay",
};

const dot: Record<SlaStatus, string> = {
  on_time: "bg-moss",
  due_soon: "bg-[#c9892d]",
  overdue: "bg-clay",
};

const statusLabel: Record<SlaStatus, string> = {
  on_time: "On time",
  due_soon: "Due soon",
  overdue: "Overdue",
};

export function DashboardView({ desk, eyebrow }: { desk: ReplyDesk; eyebrow: string }) {
  const hours = desk.settings.hours;
  const clock = clockSummary(desk.settings);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-10 md:py-8" data-testid="dashboard">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">{eyebrow}</p>
      <h1 className="mt-1 font-display text-4xl tracking-tight text-ink">What needs an answer</h1>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-[#6f675e]">
        Threads where the client wrote last. Sorted by who has been waiting longest against the {hours} business-hour reply window.
      </p>

      <section className="mt-7 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Waiting on you"
          value={`${desk.waiting} thread${desk.waiting === 1 ? "" : "s"}`}
          why="The client wrote last. Nobody on our side has replied yet."
        />
        <Stat
          label="Oldest waiting"
          value={desk.oldest?.waitLabel ?? "None"}
          why={
            desk.oldest
              ? `${desk.oldest.clientName}${desk.oldest.subject ? ` · “${desk.oldest.subject}”` : ""}`
              : "Every open thread has a reply."
          }
        />
        <Stat
          label="Due soon"
          value={String(desk.dueSoon)}
          why="Inside the last quarter of the reply window. A reply today still counts as on time."
        />
        <Stat
          label="Overdue"
          value={String(desk.overdue)}
          why={`Past the ${hours} business-hour window, and still unanswered.`}
        />
      </section>
      <WaitingAge week={desk.waiting7} ten={desk.waiting10} />

      <section className="mt-8">
        <h2 className="font-display text-[26px] text-ink">Reply next</h2>
        <p className="mb-3.5 mt-1 text-sm text-[#6f675e]">Most urgent first. Times are business hours in {desk.settings.timezone.replace("_", " ")}, {clock}.</p>
        {desk.threads.length === 0 ? (
          <p className="rounded-2xl border border-line bg-card px-4 py-5 text-sm text-[#6f675e]">Nothing is waiting on a reply.</p>
        ) : (
          <ul>
            {desk.threads.map((thread) => (
              <li key={thread.id} className="mb-2.5 rounded-2xl border border-line bg-card px-4 py-3.5">
                <Link
                  href={`/clients/${thread.clientId}`}
                  className="grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-3.5 text-inherit"
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${dot[thread.status]}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{thread.clientName}</span>
                    <span className="mt-0.5 block truncate text-sm text-[#6f675e]">{thread.subject || "Untitled thread"}</span>
                  </span>
                  <span className="text-right text-[13px] text-[#6f675e]">
                    {thread.status === "overdue" ? `Waiting ${thread.waitLabel}` : `${thread.waitLabel} in`}
                    <span className={`ml-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${pill[thread.status]}`}>
                      {statusLabel[thread.status]}
                    </span>
                  </span>
                </Link>
                <div className="mt-2 pl-6">
                  <MarkThread threadId={thread.id} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {desk.waiting > desk.threads.length ? (
          <p className="mt-2 text-sm text-[#6f675e]">Showing the {desk.threads.length} most urgent of {desk.waiting}.</p>
        ) : null}
      </section>

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-semibold text-brass">More details</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <p className="rounded-2xl border border-line bg-card px-4 py-3.5 text-sm text-[#6f675e]">
            <strong className="text-ink">{desk.weekMessages}</strong> Missive and Quo messages in and out on these clients in the last 7 days. Volume charts live on the admin dashboard.
          </p>
          <p className="rounded-2xl border border-line bg-card px-4 py-3.5 text-sm text-[#6f675e]">
            <strong className="text-ink">{desk.botDrafts}</strong> bot draft{desk.botDrafts === 1 ? " is" : "s are"} waiting for you to approve, edit, or discard. Open the client to review them.
          </p>
        </div>
      </details>
    </div>
  );
}

function Stat({ label, value, why }: { label: string; value: string; why: string }) {
  return (
    <article className="rounded-2xl border border-line bg-card px-[18px] py-4 shadow-card">
      <p className="text-[13px] text-[#6f675e]">{label}</p>
      <p className="mt-1.5 font-display text-[28px] leading-none text-ink">{value}</p>
      <p className="mt-1.5 text-[13px] leading-snug text-[#8a8175]">{why}</p>
    </article>
  );
}
