"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { applyClientFilters, compareSquads, parseFilters, parseThreadFilter, type SidebarClient, type ThreadFilter } from "@/lib/filters";

const fieldClass =
  "w-full rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-sm text-[#f6f1ea] outline-none placeholder:text-[#9c948a] focus:border-[#e7c08a]";

function adminLink(active: boolean) {
  return `rounded-lg px-2.5 py-2 text-sm ${active ? "bg-white/10 text-white" : "text-[#d9d0c6] hover:bg-white/5"}`;
}

function clientHref(id: string, search: { toString(): string }, filter?: ThreadFilter) {
  const next = new URLSearchParams(search.toString());
  if (filter) next.set("filter", filter);
  else next.delete("filter");
  const query = next.toString();
  return `/clients/${id}${query ? `?${query}` : ""}`;
}

function CountBadge({
  href,
  count,
  label,
  title,
  className,
  current,
}: {
  href: string;
  count: number;
  label: string;
  title: string;
  className: string;
  current: boolean;
}) {
  if (count < 1) return null;
  return (
    <Link
      href={href}
      title={title}
      aria-current={current ? "true" : undefined}
      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none hover:underline ${current ? "ring-1 ring-white" : ""} ${className}`}
    >
      {count} {label}
    </Link>
  );
}

export function Shell({
  clients,
  actor,
  devBypass,
  hasSample,
  isAdmin = false,
  accountSlot,
  children,
}: {
  clients: SidebarClient[];
  actor: { email: string; name: string };
  devBypass: boolean;
  hasSample: boolean;
  isAdmin?: boolean;
  accountSlot: React.ReactNode;
  children: React.ReactNode;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const filters = parseFilters(params);
  const filtered = applyClientFilters(clients, filters);
  const groups = new Map<string, SidebarClient[]>();
  for (const client of filtered) {
    const list = groups.get(client.squad) ?? [];
    list.push(client);
    groups.set(client.squad, list);
  }
  const squads = [...new Set(clients.map((client) => client.squad))].sort(compareSquads);
  const grouped = [...groups.keys()].sort(compareSquads);
  const ams = [...new Map(clients.flatMap((client) => client.ams).map((am) => [am.id, am])).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const channels = [...new Set(clients.flatMap((client) => client.channelNames))].sort((a, b) => a.localeCompare(b));
  const activeId = pathname.match(/^\/clients\/([^/]+)/)?.[1];
  useEffect(() => {
    document.querySelector("[aria-current='page']")?.scrollIntoView({ block: "center" });
  }, [activeId]);
  const threadFilter = parseThreadFilter(params.get("filter"));
  const filtersActive = Boolean(filters.cq || filters.am || filters.squad || filters.channel || filters.unread || filters.needsReply);

  return (
    <div className="grid h-screen grid-cols-1 overflow-hidden bg-paper text-ink md:grid-cols-[300px_1fr]">
      <aside className="flex h-[42vh] min-h-0 flex-col bg-espresso text-[#f6f1ea] md:h-screen" data-testid="client-sidebar">
        <div className="shrink-0 px-4 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-[#3a332c] font-display text-sm text-[#f0d7b0]">D&amp;Z</div>
            <div>
              <div className="font-display text-lg leading-none">Client Hub</div>
              <div className="mt-1 text-[11px] uppercase tracking-[0.16em] text-[#b7aea3]">Dingus &amp; Zazzy</div>
            </div>
          </div>
          {isAdmin ? (
            <nav className="mt-4 flex flex-col gap-1" aria-label="Admin">
              <Link href="/admin/analytics" className={adminLink(pathname.startsWith("/admin/analytics"))}>
                Admin dashboard
              </Link>
              <Link href="/admin/sla" className={adminLink(pathname.startsWith("/admin/sla"))}>
                Reply window
              </Link>
              <Link href="/admin/marked" className={adminLink(pathname.startsWith("/admin/marked"))}>
                Not client mail
              </Link>
            </nav>
          ) : null}
          <form key={params.toString()} action={pathname} method="get" className="mt-4 space-y-2">
            {params.get("q") ? <input type="hidden" name="q" value={params.get("q") ?? ""} /> : null}
            {threadFilter ? <input type="hidden" name="filter" value={threadFilter} /> : null}
            <input
              name="cq"
              defaultValue={filters.cq}
              placeholder="Search clients"
              aria-label="Search clients"
              className={fieldClass}
            />
            <div className="grid grid-cols-2 gap-2">
              <select name="squad" defaultValue={filters.squad} aria-label="Squad" className={fieldClass} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
                <option value="">All squads</option>
                {squads.map((squad) => (
                  <option key={squad} value={squad}>
                    {squad}
                  </option>
                ))}
              </select>
              <select name="am" defaultValue={filters.am} aria-label="Account manager" className={fieldClass} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
                <option value="">All AMs</option>
                {ams.map((am) => (
                  <option key={am.id} value={am.id}>
                    {am.name}
                  </option>
                ))}
              </select>
            </div>
            <select name="channel" defaultValue={filters.channel} aria-label="Channel" className={fieldClass} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
              <option value="">All channels</option>
              {channels.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#d9d0c6]">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" name="unread" value="1" defaultChecked={filters.unread} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
                Unread
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" name="needsReply" value="1" defaultChecked={filters.needsReply} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
                Waiting
              </label>
              <button type="submit" className="rounded-md px-1.5 py-0.5 text-[#f0d7b0] hover:bg-white/5">
                Apply
              </button>
              {filtersActive ? (
                <Link
                  href={threadFilter ? `${pathname}?filter=${threadFilter}` : pathname}
                  className="text-[#b7aea3] underline-offset-2 hover:underline"
                >
                  Clear
                </Link>
              ) : null}
            </div>
          </form>
          <p className="mt-3 text-[11px] leading-snug text-[#b7aea3]">
            {filtersActive ? `${filtered.length} of ${clients.length} match these filters` : `${clients.length} clients`}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-snug text-[#b7aea3]">
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-full bg-[#e7a07a]" aria-hidden />
              unread
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-full bg-brass" aria-hidden />
              waiting
            </span>
          </p>
          <p className="text-[11px] leading-snug text-[#9c948a]">Replies are sent only after an AM clicks Send.</p>
        </div>
        <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {grouped.length === 0 ? <p className="px-2 py-6 text-sm text-[#b7aea3]">No clients match these filters.</p> : null}
          {grouped.map((squad) => (
            <section key={squad} className="mb-3">
              <h2 className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9c948a]">{squad}</h2>
              <ul>
                {(groups.get(squad) ?? []).map((client) => {
                  const active = client.id === activeId;
                  const am = client.ams.map((person) => person.name.split(" ")[0]).join(", ");
                  const badgeFilter = active ? threadFilter : null;
                  const open = clientHref(client.id, params);
                  return (
                    <li key={client.id} className={`rounded-lg ${active ? "bg-white/10" : "hover:bg-white/5"}`}>
                      <Link href={open} aria-current={active ? "page" : undefined} className="flex items-start gap-2 px-2 pt-2">
                        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${client.unread ? "bg-[#e7a07a]" : "bg-transparent"}`} aria-hidden />
                        <span className={`min-w-0 flex-1 truncate text-sm ${client.unread ? "font-semibold text-white" : ""} ${client.status === "active" ? "" : "text-[#cfc6bc]"}`}>
                          {client.name}
                        </span>
                      </Link>
                      <div className="pb-2 pl-[22px] pr-2">
                        {client.unreadCount > 0 || client.needsReply > 0 ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            <CountBadge
                              href={clientHref(client.id, params, "unread")}
                              count={client.unreadCount}
                              label="unread"
                              title="New since you last opened the thread: a message from them, a bot draft, or a task ready to review."
                              className="bg-[#e7a07a] text-[#1c1915]"
                              current={badgeFilter === "unread"}
                            />
                            <CountBadge
                              href={clientHref(client.id, params, "waiting")}
                              count={client.needsReply}
                              label="waiting"
                              title="The client wrote last. Nobody on our side has replied yet. On time, due soon, and overdue are on the home page."
                              className="bg-brass text-[#f6f1ea]"
                              current={badgeFilter === "waiting"}
                            />
                          </span>
                        ) : null}
                        {client.waiting7 > 0 ? (
                          <p className="mt-1 text-[11px] leading-snug text-[#e7c4bc]">
                            <Link
                              href={clientHref(client.id, params, "waiting7")}
                              title="Open threads waiting at least 7 days. Threads waiting 10 or more days are included."
                              aria-current={badgeFilter === "waiting7" ? "true" : undefined}
                              className={`underline-offset-2 hover:underline ${badgeFilter === "waiting7" ? "underline" : ""}`}
                            >
                              Waiting 7+ days: {client.waiting7}
                            </Link>
                            {client.waiting10 > 0 ? (
                              <>
                                {" ("}
                                <Link
                                  href={clientHref(client.id, params, "waiting10")}
                                  title="Open threads waiting at least 10 days. This count is already included in 7+ days."
                                  aria-current={badgeFilter === "waiting10" ? "true" : undefined}
                                  className={`underline-offset-2 hover:underline ${badgeFilter === "waiting10" ? "underline" : ""}`}
                                >
                                  10+ days: {client.waiting10}
                                </Link>
                                {")"}
                              </>
                            ) : null}
                          </p>
                        ) : null}
                        <Link href={open} className="mt-0.5 block truncate text-[11px] text-[#b7aea3]">
                          {am || "Unassigned"}
                          {client.preferredChannel ? ` · ${client.preferredChannel}` : ""}
                          {client.status !== "active" ? ` · ${client.status}` : ""}
                          {client.hasMessages ? "" : " · No messages yet"}
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </aside>
      <div className="flex h-[58vh] min-h-0 min-w-0 flex-col md:h-screen">
        <header className="flex shrink-0 items-center gap-3 border-b border-line bg-[#f7f3ed] px-4 py-3 md:px-6">
          <form action="/search" className="min-w-0 flex-1">
            <label className="sr-only" htmlFor="global-search">
              Search messages
            </label>
            <input
              id="global-search"
              name="q"
              defaultValue={params.get("q") ?? ""}
              placeholder="Search messages, subjects, people"
              className="w-full max-w-xl rounded-full border border-line bg-card px-4 py-2 text-sm outline-none ring-brass/30 placeholder:text-[#8a8175] focus:ring-2"
            />
          </form>
          <div className="flex shrink-0 items-center gap-3 text-sm">
            <div className="hidden text-right sm:block">
              <div className="font-medium leading-none">{actor.name}</div>
              <div className="mt-1 text-[11px] text-[#6f675e]">{devBypass ? "Dev session" : actor.email}</div>
            </div>
            {accountSlot}
          </div>
        </header>
        {hasSample ? (
          <div className="shrink-0 border-b border-[#ead7b0] bg-[#f8efdc] px-4 py-2 text-sm text-[#6a4b16] md:px-6">
            Sample data — these messages were generated for the local demo and are not real client communications.
          </div>
        ) : null}
        {devBypass ? (
          <div className="shrink-0 border-b border-line bg-white/60 px-4 py-1.5 text-xs text-[#6f675e] md:px-6">
            Development auth bypass is on. Google sign-in is still required in production.
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
