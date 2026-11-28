"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type ThreadOption = { id: string; subject: string; platform: string };

type LinkItem = { label: string; url: string; kind: "drive" | "asset" | "brief" | "other" };
type AttachmentItem = { name: string; url: string };

export type TaskCard = {
  id: string;
  threadId: string;
  status: string;
  title: string | null;
  description: string | null;
  deliverables: string[];
  dueDate: string | null;
  priority: string | null;
  assigneeType: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  botId: string | null;
  clickupListName: string | null;
  clickupListId: string | null;
  links: LinkItem[];
  attachments: AttachmentItem[];
  notesForAm: string | null;
  sources: { title?: string; url?: string }[];
  clickupUrl: string | null;
  error: string | null;
  replyBody: string | null;
  replySubject: string | null;
  replyFrom: string | null;
  replyTo: string | null;
  replyChannel: string | null;
};

const DRAFTING = new Set(["requested", "drafting"]);

export function TaskPanel({
  clientId,
  threads,
  requests,
  selectedThreadId,
  onThreadChange,
}: {
  clientId: string;
  threads: ThreadOption[];
  requests: TaskCard[];
  selectedThreadId?: string | null;
  onThreadChange?: (threadId: string) => void;
}) {
  const router = useRouter();
  const [threadId, setThreadId] = useState(threads.find((thread) => thread.id === selectedThreadId)?.id ?? threads[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const active = requests.find((request) => request.threadId === threadId && request.status !== "failed" && request.status !== "created");

  useEffect(() => {
    if (!selectedThreadId || selectedThreadId === threadId) return;
    if (!threads.some((thread) => thread.id === selectedThreadId)) return;
    setThreadId(selectedThreadId);
  }, [selectedThreadId, threadId, threads]);

  async function createTask() {
    setMessage("");
    const response = await fetch("/api/task-requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ threadId, clientId }),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setMessage(json.error || "Could not create the task.");
      return;
    }
    setMessage("Drafting task…");
    router.refresh();
  }

  if (threads.length === 0) return null;

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Tasks</h2>
          <p className="mt-1 text-xs text-[#6f675e]">Create a ClickUp task from a thread. Nothing is created until you approve it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={threadId}
            onChange={(event) => {
              setThreadId(event.target.value);
              onThreadChange?.(event.target.value);
            }}
            className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm"
            aria-label="Thread for the new task"
          >
            {threads.map((thread) => (
              <option key={thread.id} value={thread.id}>
                {thread.subject}
              </option>
            ))}
          </select>
          <button type="button" onClick={createTask} disabled={Boolean(active)} className="rounded-full bg-espresso px-3 py-1.5 text-xs text-[#f6f1ea] disabled:opacity-50">
            Create task
          </button>
        </div>
      </div>
      {message ? <p className="mt-3 text-sm text-[#6f675e]">{message}</p> : null}
      <ul className="mt-4 space-y-4">
        {requests.map((request) => (
          <li key={request.id}>
            <TaskRow request={request} onDone={() => router.refresh()} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskRow({ request, onDone }: { request: TaskCard; onDone: () => void }) {
  if (DRAFTING.has(request.status)) {
    return (
      <article className="rounded-xl border border-line px-3 py-3 text-sm">
        <p className="font-medium">Drafting task…</p>
        <p className="mt-1 text-xs text-[#6f675e]">The bot is writing the task for this thread.</p>
      </article>
    );
  }
  if (request.status === "created" && request.clickupUrl) {
    return (
      <article className="rounded-xl border border-line px-3 py-3 text-sm">
        <p className="font-medium">{request.title || "ClickUp task"}</p>
        <a href={request.clickupUrl} className="mt-1 inline-block text-sm text-brass underline" target="_blank" rel="noreferrer">
          Open in ClickUp
        </a>
      </article>
    );
  }
  if (request.status === "approved" || request.status === "creating") {
    return (
      <article className="rounded-xl border border-line px-3 py-3 text-sm">
        <p className="font-medium">{request.title || "Task approved"}</p>
        <p className="mt-1 text-xs text-[#6f675e]">Approved. The bot will create it in ClickUp.</p>
      </article>
    );
  }
  if (request.status === "failed") {
    return (
      <article className="rounded-xl border border-line px-3 py-3 text-sm">
        <p className="font-medium">Task failed</p>
        <p className="mt-1 text-xs text-clay">{request.error || "The bot could not finish this task."}</p>
      </article>
    );
  }
  if (request.status !== "ready") return null;
  return <ReadyTask request={request} onDone={onDone} />;
}

function ReadyTask({ request, onDone }: { request: TaskCard; onDone: () => void }) {
  const [title, setTitle] = useState(request.title || "");
  const [description, setDescription] = useState(request.description || "");
  const [deliverables, setDeliverables] = useState(request.deliverables.join("\n"));
  const [dueDate, setDueDate] = useState(request.dueDate || "");
  const [priority, setPriority] = useState(request.priority || "normal");
  const [assigneeType, setAssigneeType] = useState(request.assigneeType === "bot" ? "bot" : "person");
  const [assigneeName, setAssigneeName] = useState(request.assigneeName || "");
  const [assigneeEmail, setAssigneeEmail] = useState(request.assigneeEmail || "");
  const [botId, setBotId] = useState(request.botId || "");
  const [listName, setListName] = useState(request.clickupListName || "");
  const [listId, setListId] = useState(request.clickupListId || "");
  const [links, setLinks] = useState<LinkItem[]>(request.links);
  const [attachments, setAttachments] = useState<AttachmentItem[]>(request.attachments);
  const [notes, setNotes] = useState(request.notesForAm || "");
  const [sources] = useState(request.sources);
  const [replyBody, setReplyBody] = useState(request.replyBody || "");
  const [replySubject, setReplySubject] = useState(request.replySubject || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function payload() {
    return {
      title,
      description,
      deliverables: deliverables.split("\n").map((line) => line.trim()).filter(Boolean),
      due_date: dueDate || null,
      priority,
      assignee_type: assigneeType,
      assignee_name: assigneeName || null,
      assignee_email: assigneeType === "person" ? assigneeEmail || null : null,
      bot_id: assigneeType === "bot" ? botId || null : null,
      clickup_list: { name: listName || null, id: listId || null },
      links: links.filter((link) => link.label.trim() && link.url.trim()),
      attachments: attachments.filter((file) => file.name.trim() && file.url.trim()),
      notes_for_am: notes || null,
      sources,
      reply:
        request.replyChannel && request.replyFrom && request.replyTo && replyBody.trim()
          ? {
              channel: request.replyChannel,
              from_address: request.replyFrom,
              to: request.replyTo,
              subject: replySubject,
              body: replyBody,
            }
          : null,
    };
  }

  async function approve() {
    setSaving(true);
    setError("");
    const response = await fetch(`/api/task-requests/${request.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload()),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!response.ok) {
      setError(json.error || "Could not approve the task.");
      return;
    }
    onDone();
  }

  async function discard() {
    setSaving(true);
    const response = await fetch(`/api/task-requests/${request.id}/discard`, { method: "POST" });
    setSaving(false);
    if (!response.ok) {
      setError("Could not discard the task.");
      return;
    }
    onDone();
  }

  return (
    <article className="rounded-xl border border-line px-3 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brass">Task draft ready</p>
      <label className="mt-3 block text-xs text-[#6f675e]">
        Title
        <input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
      </label>
      <label className="mt-3 block text-xs text-[#6f675e]">
        Description
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={5} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
      </label>
      <label className="mt-3 block text-xs text-[#6f675e]">
        Deliverables, one per line
        <textarea value={deliverables} onChange={(event) => setDeliverables(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
      </label>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-[#6f675e]">
          Due date
          <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
        </label>
        <label className="text-xs text-[#6f675e]">
          Priority
          <select value={priority} onChange={(event) => setPriority(event.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink">
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <span className="text-[#6f675e]">Assignee</span>
        <button type="button" onClick={() => setAssigneeType("person")} className={`rounded-full px-2 py-1 ${assigneeType === "person" ? "bg-espresso text-[#f6f1ea]" : "border border-line"}`}>
          Person
        </button>
        <button type="button" onClick={() => setAssigneeType("bot")} className={`rounded-full px-2 py-1 ${assigneeType === "bot" ? "bg-espresso text-[#f6f1ea]" : "border border-line"}`}>
          Bot
        </button>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <input value={assigneeName} onChange={(event) => setAssigneeName(event.target.value)} placeholder="Name" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
        {assigneeType === "person" ? (
          <input value={assigneeEmail} onChange={(event) => setAssigneeEmail(event.target.value)} placeholder="Email" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
        ) : (
          <input value={botId} onChange={(event) => setBotId(event.target.value)} placeholder="Bot id" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <input value={listName} onChange={(event) => setListName(event.target.value)} placeholder="ClickUp list name" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
        <input value={listId} onChange={(event) => setListId(event.target.value)} placeholder="ClickUp list id" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
      </div>
      <ItemList
        label="Links"
        rows={links}
        onAdd={() => setLinks([...links, { label: "", url: "", kind: "other" }])}
        render={(link, index) => (
          <div className="mt-1 grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <input value={link.label} onChange={(event) => setLinks(links.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))} placeholder="Label" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
            <input value={link.url} onChange={(event) => setLinks(links.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)))} placeholder="URL" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
            <select value={link.kind} onChange={(event) => setLinks(links.map((item, i) => (i === index ? { ...item, kind: event.target.value as LinkItem["kind"] } : item)))} className="rounded-lg border border-line px-2 py-1.5 text-sm">
              <option value="drive">Drive</option>
              <option value="asset">Asset</option>
              <option value="brief">Brief</option>
              <option value="other">Other</option>
            </select>
          </div>
        )}
      />
      <ItemList
        label="Attachments"
        rows={attachments}
        onAdd={() => setAttachments([...attachments, { name: "", url: "" }])}
        render={(file, index) => (
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <input value={file.name} onChange={(event) => setAttachments(attachments.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)))} placeholder="Name" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
            <input value={file.url} onChange={(event) => setAttachments(attachments.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)))} placeholder="URL" className="rounded-lg border border-line px-2 py-1.5 text-sm" />
          </div>
        )}
      />
      {notes || request.notesForAm !== undefined ? (
        <label className="mt-3 block text-xs text-[#6f675e]">
          Notes for you
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
        </label>
      ) : null}
      {request.replyFrom ? (
        <label className="mt-3 block text-xs text-[#6f675e]">
          Client reply draft
          <input value={replySubject} onChange={(event) => setReplySubject(event.target.value)} placeholder="Subject" className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
          <textarea value={replyBody} onChange={(event) => setReplyBody(event.target.value)} rows={4} className="mt-2 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" />
        </label>
      ) : null}
      {error ? <p className="mt-2 text-sm text-clay">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={saving} onClick={approve} className="rounded-full bg-espresso px-3 py-1.5 text-xs text-[#f6f1ea] disabled:opacity-50">
          Approve & send
        </button>
        <button type="button" disabled={saving} onClick={discard} className="rounded-full border border-line px-3 py-1.5 text-xs text-[#6f675e]">
          Discard
        </button>
      </div>
    </article>
  );
}

function ItemList<T>({ label, rows, onAdd, render }: { label: string; rows: T[]; onAdd: () => void; render: (row: T, index: number) => ReactNode }) {
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[#6f675e]">{label}</p>
        <button type="button" onClick={onAdd} className="text-xs text-brass">
          Add
        </button>
      </div>
      {rows.map((row, index) => (
        <div key={index}>{render(row, index)}</div>
      ))}
    </div>
  );
}
