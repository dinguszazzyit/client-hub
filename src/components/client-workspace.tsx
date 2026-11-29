"use client";

import { Composer } from "@/components/composer";
import type { ThreadMarkView } from "@/components/mark-thread";
import { TaskPanel, type TaskCard } from "@/components/task-panel";
import { ThreadList } from "@/components/thread-list";
import { Timeline } from "@/components/timeline";
import type { ThreadFilter } from "@/lib/filters";
import { channelForPlatform } from "@/lib/outbound/policy";
import { useState, type ReactNode } from "react";

type ThreadOption = {
  id: string;
  subject: string;
  platform: string;
  replyFromAddress: string | null;
  quoPhoneNumberId: string | null;
  draftStatus: string | null;
  draftingStartedAt: string | null;
  lastInboundAt: string | null;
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

export function ClientWorkspace({
  clientId,
  threads,
  taskThreads,
  requests,
  aliases,
  fallbackAddress,
  botDrafts,
  marks = [],
  messages,
  outbound,
  filter = null,
  truncated = false,
  children,
}: {
  clientId: string;
  threads: ThreadOption[];
  taskThreads: { id: string; subject: string; platform: string }[];
  requests: TaskCard[];
  aliases: string[];
  fallbackAddress: string | null;
  botDrafts: BotDraft[];
  marks?: ThreadMarkView[];
  messages: Parameters<typeof Timeline>[0]["messages"];
  outbound: Parameters<typeof Timeline>[0]["outbound"];
  filter?: ThreadFilter | null;
  truncated?: boolean;
  children?: ReactNode;
}) {
  const sendable = new Set(threads.filter((thread) => channelForPlatform(thread.platform)).map((thread) => thread.id));
  const [threadId, setThreadId] = useState(threads.find((thread) => sendable.has(thread.id))?.id ?? "");
  const [openedId, setOpenedId] = useState<string | null>(null);
  const listedIds = new Set(threads.map((thread) => thread.id));
  const outboundItems = outbound ?? [];
  const shownMessages = filter ? messages.filter((message) => listedIds.has(message.thread.id)) : messages;
  const shownOutbound = filter ? outboundItems.filter((item) => listedIds.has(item.thread.id)) : outboundItems;
  const shownRequests = filter ? requests.filter((request) => listedIds.has(request.threadId)) : requests;

  function selectThread(id: string) {
    if (!sendable.has(id)) return;
    setThreadId(id);
    setOpenedId(id);
  }

  function openThread(id: string) {
    setOpenedId(id);
    if (sendable.has(id)) setThreadId(id);
    void fetch(`/api/threads/${encodeURIComponent(id)}/read`, { method: "POST" });
  }

  return (
    <>
      <ThreadList
        filter={filter}
        threads={threads}
        selectedThreadId={openedId ?? threadId}
        truncated={truncated}
        onOpenThread={openThread}
      />
      <div className="mt-6 flex flex-col gap-6">
        <TaskPanel clientId={clientId} threads={taskThreads} requests={shownRequests} selectedThreadId={threadId} onThreadChange={openThread} />
        <Composer
          clientId={clientId}
          threads={threads}
          aliases={aliases}
          fallbackAddress={fallbackAddress}
          botDrafts={botDrafts}
          marks={marks}
          selectedThreadId={threadId}
          onThreadChange={selectThread}
          onThreadOpen={openThread}
        />
      </div>
      {children}
      <div className="mt-8">
        <h2 className="mb-3 font-display text-2xl">Timeline</h2>
        <Timeline
          messages={shownMessages}
          outbound={shownOutbound}
          selectedThreadId={threadId}
          onSelectThread={openThread}
          emptyText={filter ? "No loaded messages for these threads." : undefined}
        />
      </div>
    </>
  );
}
