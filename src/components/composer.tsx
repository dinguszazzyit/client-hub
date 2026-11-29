"use client";

import { MarkThread, type ThreadMarkView } from "@/components/mark-thread";
import { MissiveDraftStatus } from "@/components/missive-draft-status";
import { platformLabel } from "@/lib/constants";
import { MISSING_REPLY_FROM_ERROR } from "@/lib/missive/reply-from";
import { splitAddresses, unescapeNewlines } from "@/lib/outbound/addresses";
import { channelForPlatform } from "@/lib/outbound/policy";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type ThreadOption = {
  id: string;
  subject: string;
  platform: string;
  replyFromAddress: string | null;
  quoPhoneNumberId: string | null;
  draftStatus: string | null;
  draftingStartedAt: string | null;
};

type BotDraft = {
  id: string;
  threadId: string;
  body: string;
  subject: string | null;
  fromAddress: string;
  toAddress: string;
  cc: unknown;
  notesForAm: string | null;
  sources: { title?: string; url?: string }[];
  source: string;
  missiveSyncStatus?: string | null;
  missiveSyncError?: string | null;
};

export function Composer({
  clientId,
  threads,
  aliases,
  fallbackAddress,
  botDrafts = [],
  marks = [],
  selectedThreadId,
  onThreadChange,
  onThreadOpen,
}: {
  clientId: string;
  threads: ThreadOption[];
  aliases: string[];
  fallbackAddress: string | null;
  botDrafts?: BotDraft[];
  marks?: ThreadMarkView[];
  selectedThreadId?: string | null;
  onThreadChange?: (threadId: string) => void;
  onThreadOpen?: (threadId: string) => void;
}) {
  const router = useRouter();
  const missive = threads.filter((thread) => channelForPlatform(thread.platform));
  const starting = missive.find((thread) => thread.id === selectedThreadId)?.id ?? missive[0]?.id ?? "";
  const initial = fieldsFor(botDrafts, starting, missive.find((thread) => thread.id === starting) ?? missive[0], fallbackAddress);
  const [threadId, setThreadId] = useState(starting);
  const [fromAddress, setFromAddress] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [cc, setCc] = useState(initial.cc);
  const [confirming, setConfirming] = useState(false);
  const [body, setBody] = useState(initial.body);
  const [subject, setSubject] = useState(initial.subject);
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const selected = missive.find((thread) => thread.id === threadId) ?? null;
  const botDraft = botDrafts.find((draft) => draft.threadId === threadId) ?? null;
  const drafting =
    selected?.draftStatus === "drafting" &&
    selected.draftingStartedAt &&
    Date.now() - new Date(selected.draftingStartedAt).getTime() < 15 * 60 * 1000;
  const channel = selected ? channelForPlatform(selected.platform) : null;
  const fromOptions = optionsFor(selected, aliases, fallbackAddress, botDraft?.fromAddress);
  const blocked = (channel === "missive_email" && !fromAddress) || (channel === "quo_sms" && !selected?.quoPhoneNumberId);

  function chooseThread(id: string, opened = false) {
    const thread = missive.find((item) => item.id === id) ?? null;
    if (!thread) return;
    const next = fieldsFor(botDrafts, id, thread, fallbackAddress);
    setThreadId(id);
    setFromAddress(next.from);
    setTo(next.to);
    setCc(next.cc);
    setBody(next.body);
    setSubject(next.subject);
    setState("idle");
    setMessage("");
    setConfirming(false);
    onThreadChange?.(id);
    if (opened) onThreadOpen?.(id);
  }

  useEffect(() => {
    if (!selectedThreadId || selectedThreadId === threadId) return;
    chooseThread(selectedThreadId);
    // Only the thread the account manager picked should refill the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedThreadId]);

  if (missive.length === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-line bg-card px-4 py-4 text-sm text-[#6f675e]">
        {threads.length > 0
          ? "None of the threads in this list can take a reply from here."
          : "No client channel thread yet. ClickUp is internal only and is never a place to message a client."}
      </section>
    );
  }

  async function submit(action: "draft" | "approve") {
    if (blocked) {
      setState("error");
      setMessage(MISSING_REPLY_FROM_ERROR);
      return;
    }
    setState("saving");
    setMessage("");
    setLink(null);
    setConfirming(false);
    const response = await fetch("/api/outbound", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        clientId,
        threadId,
        body,
        action,
        ...(fromAddress ? { fromAddress } : {}),
        to,
        cc,
        ...(botDraft ? { outboundId: botDraft.id } : {}),
        ...(subject.trim() ? { subject: subject.trim() } : {}),
      }),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string; outboundStatus?: string };
    if (!response.ok) {
      setState("error");
      setMessage(json.error || "Could not save the message.");
      router.refresh();
      return;
    }
    setState("done");
    setMessage(action === "approve" ? "Approved. It will send on the next sync." : "Draft saved. It will not send until you confirm Send.");
    setBody("");
    router.refresh();
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="font-display text-xl text-ink">Reply</h2>
        {drafting ? <span className="rounded-full bg-[#f8efdc] px-2 py-0.5 text-xs text-[#8a5a16]">Drafting…</span> : null}
        {botDraft ? <span className="rounded-full bg-[#e5f2ef] px-2 py-0.5 text-xs text-moss">Draft ready</span> : null}
        {botDraft ? <MissiveDraftStatus outboundId={botDraft.id} status={botDraft.missiveSyncStatus ?? null} error={botDraft.missiveSyncError} /> : null}
        <p className="text-xs text-[#6f675e] sm:ml-auto">Save a draft, or confirm a send. Delivery happens only after approval, from the cron worker.</p>
      </div>
      {blocked ? (
        <p className="mt-3 text-sm text-clay" role="alert">
          {MISSING_REPLY_FROM_ERROR}
        </p>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit("draft");
        }}
        className="mt-3 space-y-3"
      >
        <label className="block text-xs font-medium text-[#6f675e]">
          Thread
          <select
            value={threadId}
            onChange={(event) => chooseThread(event.target.value, true)}
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
          >
            {missive.map((thread) => (
              <option key={thread.id} value={thread.id}>
                {platformLabel(thread.platform)} · {thread.subject}
              </option>
            ))}
          </select>
        </label>
        {threadId ? <MarkThread threadId={threadId} mark={marks.find((item) => item.threadId === threadId) ?? null} /> : null}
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
          To
          <input
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="client@example.com, other@example.com"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brass"
          />
        </label>
        <label className="block text-xs font-medium text-[#6f675e]">
          Cc
          <input
            value={cc}
            onChange={(event) => setCc(event.target.value)}
            placeholder="Optional, separated by commas"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brass"
          />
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
        {botDraft?.notesForAm ? (
          <p className="whitespace-pre-wrap rounded-xl bg-[#f8efdc] px-3 py-2 text-sm text-[#6a4b16]">Note for you: {unescapeNewlines(botDraft.notesForAm)}</p>
        ) : null}
        {botDraft && botDraft.sources.length > 0 ? (
          <ul className="text-xs text-[#6f675e]">
            {botDraft.sources.map((source) => (
              <li key={source.url || source.title}>
                {source.url ? (
                  <a href={source.url} className="underline" target="_blank" rel="noreferrer">
                    {source.title || source.url}
                  </a>
                ) : (
                  source.title
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {confirming ? (
          <div className="rounded-xl border border-[#ead7b0] bg-[#f8efdc] px-3 py-3 text-sm text-[#6a4b16]">
            <p>Send this message to the client? A signed-in D&amp;Z account manager has to approve it, and the worker delivers it.</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => submit("approve")} className="rounded-full bg-espresso px-3 py-1.5 text-xs text-[#f6f1ea]">
                Confirm send
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-full border border-line px-3 py-1.5 text-xs">
                Cancel
              </button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {botDraft ? (
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/outbound", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ action: "discard", clientId, threadId, outboundId: botDraft.id, body: botDraft.body }),
                });
                setBody("");
                router.refresh();
              }}
              className="rounded-full border border-line px-4 py-2 text-sm"
            >
              Discard
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => submit("draft")}
            disabled={state === "saving" || !body.trim()}
            className="rounded-full border border-line px-4 py-2 text-sm disabled:opacity-50"
          >
            Save draft
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={state === "saving" || !body.trim() || blocked}
            className="rounded-full bg-espresso px-4 py-2 text-sm text-[#f6f1ea] disabled:opacity-50"
          >
            {state === "saving" ? "Saving…" : "Send"}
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

function fieldsFor(drafts: BotDraft[], threadId: string, thread: ThreadOption | null | undefined, fallbackAddress: string | null) {
  const draft = drafts.find((item) => item.threadId === threadId);
  return {
    body: unescapeNewlines(draft?.body ?? ""),
    subject: draft?.subject ?? "",
    from: draft?.fromAddress || defaultFrom(thread, fallbackAddress),
    to: splitAddresses(draft?.toAddress).join(", "),
    cc: splitAddresses(draft?.cc).join(", "),
  };
}

function optionsFor(thread: ThreadOption | null, aliases: string[], fallbackAddress: string | null, draftFrom?: string) {
  const options = new Set(aliases);
  if (thread?.replyFromAddress) options.add(thread.replyFromAddress);
  if (draftFrom) options.add(draftFrom);
  if (!thread?.replyFromAddress && fallbackAddress) options.add(fallbackAddress);
  return [...options].sort();
}
