"use client";

import { MARK_KINDS, MARK_LABEL, type MarkKind } from "@/lib/triage/kinds";
import { useRouter } from "next/navigation";
import { useState } from "react";

export type ThreadMarkView = {
  threadId: string;
  kind: MarkKind;
  markedByEmail: string;
  markedAt: string;
};

export function MarkThread({ threadId, mark }: { threadId: string; mark?: ThreadMarkView | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function send(kind?: MarkKind) {
    setPending(true);
    setError(null);
    const response = await fetch(`/api/threads/${threadId}/mark`, {
      method: kind ? "PUT" : "DELETE",
      headers: { "content-type": "application/json" },
      body: kind ? JSON.stringify({ kind }) : undefined,
    });
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    setPending(false);
    if (!response.ok) {
      setError(body?.error || "Could not update this thread.");
      return;
    }
    setOpen(false);
    router.refresh();
  }

  if (mark) {
    const when = new Date(mark.markedAt);
    const label = Number.isNaN(when.getTime()) ? mark.markedAt : when.toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return (
      <div className="text-xs text-[#6f675e]">
        <p>
          Marked as {MARK_LABEL[mark.kind].toLowerCase()} by {mark.markedByEmail} on {label}. It is left out of waiting and reply-time counts.
        </p>
        <button type="button" disabled={pending} onClick={() => send()} className="mt-1 font-semibold text-brass disabled:opacity-50">
          Undo
        </button>
        {error ? <p className="mt-1 text-clay">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="text-xs">
      <button type="button" onClick={() => setOpen((value) => !value)} className="font-semibold text-[#8a8175]">
        Not client mail
      </button>
      {open ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {MARK_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={pending}
              onClick={() => send(kind)}
              className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] text-ink disabled:opacity-50"
            >
              {MARK_LABEL[kind]}
            </button>
          ))}
        </div>
      ) : null}
      {error ? <p className="mt-1 text-clay">{error}</p> : null}
    </div>
  );
}
