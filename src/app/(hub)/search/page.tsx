import { HubFrame } from "@/components/hub-frame";
import { scopeFromViewer } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { platformLabel } from "@/lib/constants";
import { formatPair } from "@/lib/format";
import { searchMessages } from "@/lib/queries";
import { previewText } from "@/lib/text";
import Link from "next/link";

export const metadata = { title: "Search" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return <HubFrame />;
  if (viewer.kind === "unassigned") return <HubFrame />;
  const params = await searchParams;
  const q = (Array.isArray(params.q) ? params.q[0] : params.q) || "";
  const results = q.trim().length >= 2 ? await searchMessages(q, scopeFromViewer(viewer)) : [];

  return (
    <HubFrame>
      <div className="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Search</p>
        <h1 className="mt-1 font-display text-4xl">Messages</h1>
        <form action="/search" className="mt-4">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search at least 2 characters"
            aria-label="Search messages"
            className="w-full rounded-full border border-line bg-card px-4 py-2 text-sm outline-none focus:border-brass"
          />
        </form>
        {q.trim().length > 0 && q.trim().length < 2 ? (
          <p className="mt-4 text-sm text-[#6f675e]">Type at least 2 characters.</p>
        ) : null}
        {q.trim().length >= 2 ? (
          <p className="mt-4 text-sm text-[#6f675e]">
            {results.length} result{results.length === 1 ? "" : "s"} for “{q.trim()}”
          </p>
        ) : null}
        <ul className="mt-4 space-y-3">
          {results.map((message) => {
            const when = formatPair(message.sentAt);
            return (
              <li key={message.id} className="rounded-2xl border border-line bg-card px-4 py-3 shadow-card">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6f675e]">
                  <span>{platformLabel(message.platform)}</span>
                  <span>{message.direction}</span>
                  <span title={when.absolute}>{when.relative}</span>
                  {message.sample ? <span className="uppercase tracking-wide text-[#6a4b16]">Sample</span> : null}
                </div>
                <h2 className="mt-1 text-sm font-medium">
                  {message.client ? (
                    <Link href={`/clients/${message.client.id}#message-${message.id}`} className="hover:underline">
                      {message.client.name}
                    </Link>
                  ) : (
                    "Unassigned"
                  )}
                  <span className="font-normal text-[#6f675e]"> · {message.thread.subject || message.subject || "Untitled"}</span>
                </h2>
                <p className="mt-1 text-sm text-[#3c372f]">{previewText(message.bodyText || message.subject || "", 220)}</p>
                <p className="mt-1 text-xs text-[#6f675e]">{message.senderName || message.senderAddress}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </HubFrame>
  );
}
