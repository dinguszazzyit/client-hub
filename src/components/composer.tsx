"use client";

import { platformLabel } from "@/lib/constants";
import { MISSING_REPLY_FROM_ERROR } from "@/lib/missive/reply-from";
import { useRouter } from "next/navigation";
import { useState } from "react";

type ThreadOption = {
  id: string;
  subject: string;
  platform: string;
  replyFromAddress: string | null;
};

export function Composer({
  clientId,
  threads,
  aliases,
  fallbackAddress,
}: {
  clientId: string;
  threads: ThreadOption[];
  aliases: string[];
  fallbackAddress: string | null;
}) {
  const router = useRouter();
  const missive = threads.filter((thread) => thread.platform === "missive");
  const [threadId, setThreadId] = useState(missive[0]?.id ?? "");
  const [fromAddress, setFromAddress] = useState(defaultFrom(missive[0], fallbackAddress));
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const selected = missive.find((thread) => thread.id === threadId) ?? null;
  const fromOptions = optionsFor(selected, aliases, fallbackAddress);
  const blocked = !fromAddress;

  if (missive.length === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-line bg-card px-4 py-4 text-sm text-[#6f675e]">
        No Missive thread yet, so there is nowhere to leave a draft. Slack, ClickUp, and Fireflies connectors are stubs and never send.
      </section>
    );
  }

  function chooseThread(id: string) {
    const thread = missive.find((item) => item.id === id) ?? null;
    setThreadId(id);
    setFromAddress(defaultFrom(thread, fallbackAddress));
    setState("idle");
    setMessage("");
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!fromAddress) {
      setState("error");
      setMessage(MISSING_REPLY_FROM_ERROR);
      return;
    }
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
        fromAddress,
        ...(subject.trim() ? { subject: subject.trim() } : {}),
      }),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string; sourceUrl?: string; fromAddress?: string };
    if (!response.ok) {
      setState("error");
      setMessage(json.error || "Could not create the draft.");
      router.refresh();
      return;
    }
    setState("done");
    setMessage(`Draft created in Missive from ${json.fromAddress || fromAddress}. Nothing was sent.`);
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
      {blocked ? (
        <p className="mt-3 text-sm text-clay" role="alert">
          {MISSING_REPLY_FROM_ERROR}
        </p>
      ) : null}
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <label className="block text-xs font-medium text-[#6f675e]">
          Thread
          <select
            value={threadId}
            onChange={(event) => chooseThread(event.target.value)}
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
          From
          <select
            value={fromAddress}
            onChange={(event) => setFromAddress(event.target.value)}
            disabled={fromOptions.length === 0}
            aria-label="From address"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink disabled:bg-[#f6f1ea]"
          >
            {fromOptions.length === 0 ? <option value="">No D&Z alias</option> : null}
            {fromOptions.map((address) => (
              <option key={address} value={address}>
                {address}
                {selected?.replyFromAddress === address ? " · this thread" : ""}
                {!selected?.replyFromAddress && fallbackAddress === address ? " · fallback" : ""}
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
            disabled={state === "saving" || !body.trim() || blocked}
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

function defaultFrom(thread: ThreadOption | null | undefined, fallbackAddress: string | null) {
  return thread?.replyFromAddress || fallbackAddress || "";
}

function optionsFor(thread: ThreadOption | null, aliases: string[], fallbackAddress: string | null) {
  const options = new Set(aliases);
  if (thread?.replyFromAddress) options.add(thread.replyFromAddress);
  if (!thread?.replyFromAddress && fallbackAddress) options.add(fallbackAddress);
  return [...options].sort();
}
