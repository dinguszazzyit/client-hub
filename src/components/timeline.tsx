"use client";

import { PlatformIcon } from "@/components/platform-icon";
import { platformLabel } from "@/lib/constants";
import { formatPair } from "@/lib/format";
import { displayBody, previewText } from "@/lib/text";

type OutboundItem = {
  id: string;
  status: string;
  channel: string;
  body: string;
  subject: string | null;
  createdAt: Date | string;
  error: string | null;
  fromAddress: string;
  toAddress: string;
  thread: { id: string; subject: string | null; platform: string };
};

type TimelineMessage = {
  id: string;
  platform: string;
  direction: string;
  senderName: string | null;
  senderAddress: string | null;
  subject: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  sentAt: Date | string;
  sourceUrl: string | null;
  sample: boolean;
  thread: { id: string; subject: string | null; platform: string };
};

export function Timeline({
  messages,
  outbound = [],
  selectedThreadId,
  onSelectThread,
  emptyText,
}: {
  messages: TimelineMessage[];
  outbound?: OutboundItem[];
  selectedThreadId?: string | null;
  onSelectThread?: (threadId: string) => void;
  emptyText?: string;
}) {
  const entries = [
    ...messages.map((message) => ({ kind: "message" as const, at: asDate(message.sentAt).getTime(), message })),
    ...outbound.map((item) => ({ kind: "outbound" as const, at: asDate(item.createdAt).getTime(), item })),
  ].sort((a, b) => b.at - a.at);
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-card px-5 py-10 text-sm text-[#6f675e]" data-testid="timeline">
        {emptyText ?? (
          <>
            No messages for this client yet. Run a Missive sync or push a message to <code className="text-ink">POST /api/ingest</code>.
          </>
        )}
      </div>
    );
  }

  return (
    <ol className="relative space-y-3 border-l border-line pl-6" data-testid="timeline">
      {entries.map((entry) => {
        if (entry.kind === "outbound") {
          const item = entry.item;
          return (
            <li key={item.id} className="relative">
              <span className="absolute -left-[37px] top-3">
                <PlatformIcon platform={item.thread.platform} />
              </span>
              <article className={`rounded-2xl border border-dashed px-4 py-3 ${selectedThreadId === item.thread.id ? "border-brass bg-[#fbf8f3]" : "border-[#ead7b0] bg-[#fbf8f3]"}`}>
                <button type="button" onClick={() => onSelectThread?.(item.thread.id)} className="w-full text-left">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-[#f8efdc] px-2 py-0.5 font-medium uppercase tracking-wide text-[#8a5a16]">{item.status}</span>
                  <span>{item.channel}</span>
                  <span className="text-[#6f675e]">{item.fromAddress} → {item.toAddress}</span>
                </div>
                <h3 className="mt-2 text-sm font-medium">{item.thread.subject || item.subject || "Outbound"}</h3>
                <p className="mt-1 line-clamp-3 text-sm text-[#3c372f]">{item.body}</p>
                {item.error ? <p className="mt-1 text-xs text-clay">{item.error}</p> : null}
                </button>
              </article>
            </li>
          );
        }
        const message = entry.message;
        const sentAt = asDate(message.sentAt);
        const when = formatPair(sentAt);
        const author = message.senderName || message.senderAddress || "Unknown";
        const thread = message.thread.subject || message.subject || "Untitled thread";
        const body = previewText(displayBody(message), 320);
        const inbound = message.direction === "inbound";
        const selected = selectedThreadId === message.thread.id;
        return (
          <li key={message.id} id={`message-${message.id}`} className="relative">
            <span className="absolute -left-[37px] top-3">
              <PlatformIcon platform={message.platform} />
            </span>
            <article className={`rounded-2xl border bg-card px-4 py-3 shadow-card ${selected ? "border-brass" : "border-line"}`}>
              <button type="button" onClick={() => onSelectThread?.(message.thread.id)} className="w-full text-left">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full px-2 py-0.5 font-medium ${inbound ? "bg-[#e5f2ef] text-moss" : "bg-[#f8efdc] text-[#8a5a16]"}`}>
                  {inbound ? "Inbound" : "Outbound"}
                </span>
                <span className="font-medium text-ink">{author}</span>
                {message.senderAddress ? <span className="text-[#6f675e]">{message.senderAddress}</span> : null}
                <span className="text-[#8a8175]">{platformLabel(message.platform)}</span>
                {message.sample ? <span className="rounded-full bg-[#f3e2c4] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#6a4b16]">Sample</span> : null}
              </div>
              <h3 className="mt-2 text-sm font-medium text-ink">{thread}</h3>
              {body ? <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-[#3c372f]">{body}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#6f675e]">
                <time dateTime={sentAt.toISOString()} title={when.absolute}>
                  {when.relative}
                  <span className="text-[#8a8175]"> · {when.absolute}</span>
                </time>
              </div>
              </button>
              {message.sourceUrl ? (
                <a href={message.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-medium text-moss underline-offset-2 hover:underline">
                  {message.sample ? "Sample source" : `Open in ${platformLabel(message.platform)}`}
                </a>
              ) : null}
            </article>
          </li>
        );
      })}
    </ol>
  );
}

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}
