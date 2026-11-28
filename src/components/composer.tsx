"use client";

import { platformLabel } from "@/lib/constants";
import { useRouter } from "next/navigation";
import { useState } from "react";

type ThreadOption = { id: string; subject: string; platform: string };

export function Composer({ clientId, threads }: { clientId: string; threads: ThreadOption[] }) {
  const router = useRouter();
  const missive = threads.filter((thread) => thread.platform === "missive");
  const [threadId, setThreadId] = useState(missive[0]?.id ?? "");
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState<string | null>(null);

  if (missive.length === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-line bg-card px-4 py-4 text-sm text-[#6f675e]">
        No Missive thread yet, so there is nowhere to leave a draft. Slack, ClickUp, and Fireflies connectors are stubs and never send.
      </section>
    );
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setState("saving");
    setMessage("");
    setLink(null);
    const response = await fetch("/api/drafts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        clientId,
        threadId,
        body,
        ...(subject.trim() ? { subject: subject.trim() } : {}),
      }),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string; sourceUrl?: string };
    if (!response.ok) {
      setState("error");
      setMessage(json.error || "Could not create the draft.");
      router.refresh();
      return;
    }
    setState("done");
    setMessage("Draft created in Missive. Nothing was sent.");
    setLink(json.sourceUrl || null);
    setBody("");
    router.refresh();
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl text-ink">Reply</h2>
        <p className="text-xs text-[#6f675e]">Creates a Missive draft. Nothing is sent until someone sends it in Missive.</p>
      </div>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <label className="block text-xs font-medium text-[#6f675e]">
          Thread
          <select
            value={threadId}
            onChange={(event) => setThreadId(event.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
          >
            {missive.map((thread) => (
              <option key={thread.id} value={thread.id}>
                {platformLabel(thread.platform)} · {thread.subject}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-[#6f675e]">
          Subject
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Leave blank to reply on the thread subject"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brass"
          />
        </label>
        <label className="block text-xs font-medium text-[#6f675e]">
          Draft
          <textarea
            required
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={5}
            placeholder="Write the reply. It stays a draft."
            className="mt-1 w-full resize-y rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brass"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={state === "saving" || !body.trim()}
            className="rounded-full bg-espresso px-4 py-2 text-sm text-[#f6f1ea] disabled:opacity-50"
          >
            {state === "saving" ? "Creating draft…" : "Create Missive draft"}
          </button>
          {message ? (
            <p className={`text-sm ${state === "error" ? "text-clay" : "text-moss"}`}>
              {message}{" "}
              {link ? (
                <a href={link} className="underline" target="_blank" rel="noreferrer">
                  Open draft
                </a>
              ) : null}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
