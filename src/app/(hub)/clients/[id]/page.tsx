import { Composer } from "@/components/composer";
import { HubFrame } from "@/components/hub-frame";
import { TaskPanel, type TaskCard } from "@/components/task-panel";
import { Timeline } from "@/components/timeline";
import { formatPair } from "@/lib/format";
import { scopeFromViewer } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { configuredFallbackAddress } from "@/lib/missive/reply-from";
import { clearStaleDrafting } from "@/lib/bot/drafts";
import { clearStaleTaskDrafting } from "@/lib/tasks/requests";
import { getClientPage, markThreadsRead } from "@/lib/queries";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const viewer = await getViewer();
  const page = viewer.kind === "am" || viewer.kind === "admin" ? await getClientPage(id, scopeFromViewer(viewer)) : null;
  return { title: page?.client.name || "Client" };
}

export default async function ClientPage({ params }: Params) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") redirect("/login");
  if (viewer.kind === "unassigned") return <HubFrame />;
  const { id } = await params;
  const scope = scopeFromViewer(viewer);
  await clearStaleDrafting();
  await clearStaleTaskDrafting();
  const page = await getClientPage(id, scope);
  if (!page) notFound();
  await markThreadsRead(viewer.email, id, viewer.amId);
  const { client, messages, openThreads, lastInbound, lastOutbound, messages30, drafts, missiveThreads, outbound, taskRequests, replyAliases } = page;
  const inbound = formatPair(lastInbound?.sentAt);
  const outboundWhen = formatPair(lastOutbound?.sentAt);

  return (
    <HubFrame>
      <div className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">{client.squad}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl text-ink">{client.name}</h1>
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs uppercase tracking-wide text-[#6f675e]">{client.status}</span>
        </div>
        {client.domains.length > 0 ? (
          <p className="mt-2 text-sm text-[#6f675e]">{client.domains.map((domain) => domain.domain).join(" · ")}</p>
        ) : null}
        {client.missiveLabelName ? <p className="mt-1 text-xs text-[#8a8175]">Missive label: {client.missiveLabelName}</p> : null}

        <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label="Assigned AMs" value={client.ams.map((link) => link.am.name).join(", ") || "Unassigned"} />
          <Stat label="Preferred channel" value={client.preferredChannel || "Not set"} />
          <Stat label="Last inbound" value={inbound.relative} detail={inbound.absolute} />
          <Stat label="Last outbound" value={outboundWhen.relative} detail={outboundWhen.absolute} />
          <Stat label="Open threads" value={String(openThreads)} />
          <Stat label="Messages, 30 days" value={String(messages30)} />
        </dl>

        <div className="mt-8">
          <h2 className="mb-3 font-display text-2xl">Timeline</h2>
          {messages.length === 300 ? <p className="mb-3 text-xs text-[#6f675e]">Showing the latest 300 messages.</p> : null}
          <Timeline messages={messages} outbound={outbound} />
        </div>

        <div className="mt-6">
          <TaskPanel
            clientId={client.id}
            threads={missiveThreads.map((thread) => ({
              id: thread.id,
              subject: thread.subject || "Untitled thread",
              platform: thread.platform,
            }))}
            requests={taskRequests.map(toTaskCard)}
          />
          <Composer
            clientId={client.id}
            aliases={replyAliases}
            fallbackAddress={configuredFallbackAddress()}
            threads={missiveThreads.map((thread) => ({
              id: thread.id,
              subject: thread.subject || "Untitled thread",
              platform: thread.platform,
              replyFromAddress: thread.replyFromAddress,
              quoPhoneNumberId: thread.quoPhoneNumberId,
              draftStatus: thread.draftStatus,
              draftingStartedAt: thread.draftingStartedAt?.toISOString() ?? null,
            }))}
            botDrafts={outbound
              .filter((item) => item.source === "bot" && item.status === "draft")
              .map((item) => ({
                id: item.id,
                threadId: item.threadId,
                body: item.body,
                subject: item.subject,
                fromAddress: item.fromAddress,
                notesForAm: item.notesForAm,
                sources: Array.isArray(item.sources) ? (item.sources as { title?: string; url?: string }[]) : [],
              }))}
          />
        </div>

        {drafts.length > 0 ? (
          <section className="mt-6">
            <h2 className="font-display text-2xl">Draft log</h2>
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {drafts.map((draft) => {
                const when = formatPair(draft.createdAt);
                return (
                  <li key={draft.id} className="px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{draft.subject || "Untitled draft"}</span>
                      <span className={draft.status === "created" ? "text-moss" : "text-clay"}>{draft.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#6f675e]">
                      {draft.createdByEmail} · <span title={when.absolute}>{when.relative}</span>
                      {draft.error ? ` · ${draft.error}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </HubFrame>
  );
}

function toTaskCard(request: {
  id: string;
  threadId: string;
  status: string;
  title: string | null;
  description: string | null;
  deliverables: unknown;
  dueDate: Date | null;
  priority: string | null;
  assigneeType: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  botId: string | null;
  clickupListName: string | null;
  clickupListId: string | null;
  links: unknown;
  attachments: unknown;
  notesForAm: string | null;
  sources: unknown;
  clickupUrl: string | null;
  error: string | null;
  outbound: { body: string; subject: string | null; fromAddress: string; toAddress: string; channel: string } | null;
}): TaskCard {
  return {
    id: request.id,
    threadId: request.threadId,
    status: request.status,
    title: request.title,
    description: request.description,
    deliverables: asStrings(request.deliverables),
    dueDate: request.dueDate ? request.dueDate.toISOString().slice(0, 10) : null,
    priority: request.priority,
    assigneeType: request.assigneeType,
    assigneeName: request.assigneeName,
    assigneeEmail: request.assigneeEmail,
    botId: request.botId,
    clickupListName: request.clickupListName,
    clickupListId: request.clickupListId,
    links: asObjects(request.links),
    attachments: asObjects(request.attachments),
    notesForAm: request.notesForAm,
    sources: asObjects(request.sources),
    clickupUrl: request.clickupUrl,
    error: request.error,
    replyBody: request.outbound?.body ?? null,
    replySubject: request.outbound?.subject ?? null,
    replyFrom: request.outbound?.fromAddress ?? null,
    replyTo: request.outbound?.toAddress ?? null,
    replyChannel: request.outbound?.channel ?? null,
  };
}

function asStrings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asObjects<T>(value: unknown): T[] {
  return Array.isArray(value) ? value.filter((item): item is T => Boolean(item) && typeof item === "object") : [];
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-card">
      <dt className="text-[11px] uppercase tracking-[0.14em] text-[#6f675e]">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink" title={detail}>
        {value}
      </dd>
    </div>
  );
}
