"use client";

import { platformLabel } from "@/lib/constants";
import { threadFilterLabel, type ThreadFilter } from "@/lib/filters";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

type ListedThread = {
  id: string;
  subject: string | null;
  platform: string;
  lastInboundAt: string | null;
};

const DETAIL: Record<ThreadFilter, string> = {
  unread: "New since you last opened the thread: a message from them, a bot draft, or a task ready to review.",
  waiting: "The client wrote last. The thread is still open, and nobody on our side has replied.",
  waiting7: "Waiting at least 7 calendar days. Threads waiting 10 or more days are included.",
  waiting10: "Waiting at least 10 calendar days. These threads are also included in the 7-day count.",
};

export function ThreadList({
  filter,
  threads,
  selectedThreadId,
  truncated,
  onOpenThread,
}: {
  filter: ThreadFilter | null;
  threads: ListedThread[];
  selectedThreadId: string;
  truncated: boolean;
  onOpenThread: (threadId: string) => void;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = filter;

  function hrefFor(next: ThreadFilter | null) {
    const query = new URLSearchParams(params.toString());
    if (next) query.set("filter", next);
    else query.delete("filter");
    const text = query.toString();
    return text ? `${pathname}?${text}` : pathname;
  }

  const waitingOn = active === "waiting" || active === "waiting7" || active === "waiting10";
  const toggles: { label: string; filter: ThreadFilter | null; current: boolean; on: boolean }[] = [
    { label: "All", filter: null, current: !active, on: !active },
    { label: "Unread", filter: "unread", current: active === "unread", on: active === "unread" },
    { label: "Waiting", filter: "waiting", current: active === "waiting", on: waitingOn },
  ];

  return (
    <section className="mt-6" data-testid="thread-list">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-2xl text-ink">Threads</h2>
        <nav aria-label="Which threads to show" className="inline-flex rounded-full border border-line bg-[#f6f1ea] p-0.5">
          {toggles.map((item) => (
            <Link
              key={item.label}
              href={hrefFor(item.filter)}
              aria-current={item.current ? "page" : undefined}
              className={`rounded-full px-3 py-1 text-xs font-medium ${item.on ? "bg-ink text-white" : "text-[#6f675e] hover:text-ink"}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {active ? (
          <Link
            href={hrefFor(null)}
            aria-label={`Clear ${threadFilterLabel(active)} filter`}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink hover:border-brass"
            data-testid="thread-filter-chip"
          >
            {threadFilterLabel(active)}
            <span aria-hidden="true">×</span>
          </Link>
        ) : null}
      </div>
      <p className="mt-2 text-sm text-[#6f675e]" data-testid="thread-filter-count">
        {summary(active, threads.length, truncated)}
      </p>
      {active ? <p className="mt-1 text-xs text-[#8a8175]">{DETAIL[active]}</p> : null}
      {threads.length > 0 ? (
        <ul className="mt-3 max-h-[40rem] divide-y divide-line overflow-y-auto rounded-2xl border border-line bg-card">
          {threads.map((thread) => {
            const selected = thread.id === selectedThreadId;
            const age = ageLabel(thread.lastInboundAt);
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={() => onOpenThread(thread.id)}
                  aria-current={selected ? "true" : undefined}
                  className={`flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-[#fbf8f3] ${selected ? "bg-[#fbf8f3]" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{thread.subject || "Untitled thread"}</span>
                    <span className="text-xs text-[#6f675e]">{platformLabel(thread.platform)}</span>
                  </span>
                  {age ? <span className="shrink-0 text-xs text-[#6f675e]">{age}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

function summary(filter: ThreadFilter | null, count: number, truncated: boolean) {
  if (!filter) {
    if (count === 0) return "No recent threads.";
    if (truncated) return `Showing the ${count} most recent threads.`;
    return `${count} recent thread${count === 1 ? "" : "s"}.`;
  }
  if (count === 0) {
    if (filter === "unread") return "No unread threads.";
    if (filter === "waiting") return "No threads waiting on a reply.";
    if (filter === "waiting7") return "No threads waiting 7+ days.";
    return "No threads waiting 10+ days.";
  }
  if (filter === "unread") return `${count} unread`;
  if (filter === "waiting") return `${count} waiting`;
  if (filter === "waiting7") return `${count} waiting 7+ days`;
  return `${count} waiting 10+ days`;
}

function ageLabel(iso: string | null) {
  if (!iso) return null;
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return null;
  if (days === 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}
