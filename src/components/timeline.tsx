import { PlatformIcon } from "@/components/platform-icon";
import { platformLabel } from "@/lib/constants";
import { formatPair } from "@/lib/format";
import { displayBody, previewText } from "@/lib/text";

type TimelineMessage = {
  id: string;
  platform: string;
  direction: string;
  senderName: string | null;
  senderAddress: string | null;
  subject: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  sentAt: Date;
  sourceUrl: string | null;
  sample: boolean;
  thread: { id: string; subject: string | null; platform: string };
};

export function Timeline({ messages }: { messages: TimelineMessage[] }) {
  if (messages.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-card px-5 py-10 text-sm text-[#6f675e]" data-testid="timeline">
        No messages for this client yet. Run a Missive sync or push a message to <code className="text-ink">POST /api/ingest</code>.
      </div>
    );
  }

  return (
    <ol className="relative space-y-3 border-l border-line pl-6" data-testid="timeline">
      {messages.map((message) => {
        const when = formatPair(message.sentAt);
        const author = message.senderName || message.senderAddress || "Unknown";
        const thread = message.thread.subject || message.subject || "Untitled thread";
        const body = previewText(displayBody(message), 320);
        const inbound = message.direction === "inbound";
        return (
          <li key={message.id} id={`message-${message.id}`} className="relative">
            <span className="absolute -left-[37px] top-3">
              <PlatformIcon platform={message.platform} />
            </span>
            <article className="rounded-2xl border border-line bg-card px-4 py-3 shadow-card">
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
                <time dateTime={message.sentAt.toISOString()} title={when.absolute}>
                  {when.relative}
                  <span className="text-[#8a8175]"> · {when.absolute}</span>
                </time>
                {message.sourceUrl ? (
                  <a href={message.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-moss underline-offset-2 hover:underline">
                    {message.sample ? "Sample source" : `Open in ${platformLabel(message.platform)}`}
                  </a>
                ) : null}
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}
