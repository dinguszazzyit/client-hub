"use client";

import { Composer } from "@/components/composer";
import type { ThreadMarkView } from "@/components/mark-thread";
import { TaskPanel, type TaskCard } from "@/components/task-panel";
import { Timeline } from "@/components/timeline";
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
  children?: ReactNode;
}) {
  const sendable = new Set(threads.filter((thread) => channelForPlatform(thread.platform)).map((thread) => thread.id));
  const [threadId, setThreadId] = useState(threads.find((thread) => sendable.has(thread.id))?.id ?? "");

  function selectThread(id: string) {
    if (!sendable.has(id)) return;
    setThreadId(id);
  }

  return (
    <>
      <div className="mt-6 flex flex-col gap-6">
        <TaskPanel clientId={clientId} threads={taskThreads} requests={requests} selectedThreadId={threadId} onThreadChange={selectThread} />
        <Composer
          clientId={clientId}
          threads={threads}
          aliases={aliases}
          fallbackAddress={fallbackAddress}
          botDrafts={botDrafts}
          marks={marks}
          selectedThreadId={threadId}
          onThreadChange={selectThread}
        />
      </div>
      {children}
      <div className="mt-8">
        <h2 className="mb-3 font-display text-2xl">Timeline</h2>
        <Timeline messages={messages} outbound={outbound} selectedThreadId={threadId} onSelectThread={selectThread} />
      </div>
    </>
  );
}
