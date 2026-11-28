import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BACKFILL_WINDOW_MS,
  INCREMENTAL_OVERLAP_MS,
  LOCK_STALE_MS,
  SYNC_BUDGET_MS,
  needsHistoricalBackfill,
  nextPageUntil,
  pageReachedFloor,
  sameConversationActivity,
  unreadMessageIds,
} from "@/lib/missive/checkpoint";
import { createMissiveClient, MissiveApiError } from "@/lib/missive/client";
import { importMissiveConversation, loadMissiveContext } from "@/lib/missive/import";
import { writeBackIngest } from "@/lib/missive/writeback";
import { listConversationMessages, mailboxFiltersFromEnv } from "@/lib/missive/paginate";
import { clampConversationLimit } from "@/lib/missive/rate-limit";
import type { MissiveConversation, MissiveHttp, MissiveMessage } from "@/lib/missive/types";

const SYNC_ID = "missive";

export type MissiveSyncResult = {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  mode: "backfill" | "incremental";
  conversations: number;
  messages: number;
  matchedClients: number;
  unmatched: number;
  errors: { id?: string; message: string }[];
  since: string;
  until: string;
  backfillComplete: boolean;
  nextCheckpoint: string | null;
  stoppedForBudget: boolean;
};

export async function syncMissive(opts: {
  mode: "backfill" | "incremental";
  client?: MissiveHttp;
  now?: Date;
  budgetMs?: number;
  clock?: () => number;
}): Promise<MissiveSyncResult> {
  const now = opts.now ?? new Date();
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.budgetMs ?? SYNC_BUDGET_MS);
  const outOfTime = () => clock() >= deadline;
  const base = (partial: Partial<MissiveSyncResult>): MissiveSyncResult => ({
    ok: partial.ok ?? true,
    skipped: partial.skipped ?? false,
    reason: partial.reason,
    mode: partial.mode ?? opts.mode,
    conversations: partial.conversations ?? 0,
    messages: partial.messages ?? 0,
    matchedClients: partial.matchedClients ?? 0,
    unmatched: partial.unmatched ?? 0,
    errors: partial.errors ?? [],
    since: partial.since ?? now.toISOString(),
    until: now.toISOString(),
    backfillComplete: partial.backfillComplete ?? false,
    nextCheckpoint: partial.nextCheckpoint ?? null,
    stoppedForBudget: partial.stoppedForBudget ?? false,
  });

  if (!process.env.MISSIVE_API_TOKEN?.trim() && !opts.client) {
    return base({
      ok: true,
      skipped: true,
      reason: "MISSIVE_API_TOKEN is not set. Missive sync was skipped.",
    });
  }

  let mailboxes: Record<string, string>[];
  try {
    mailboxes = mailboxFiltersFromEnv();
  } catch (error) {
    return base({
      ok: false,
      reason: error instanceof Error ? error.message : "Missing Missive mailbox filter",
    });
  }

  const claimed = await claimLock(now);
  if (!claimed) {
    const state = await prisma.syncState.findUnique({ where: { id: SYNC_ID } });
    return base({
      ok: true,
      skipped: true,
      reason: "Another Missive sync is already running",
      backfillComplete: state?.backfillComplete ?? false,
      nextCheckpoint: state?.backfillUntil?.toISOString() ?? null,
    });
  }

  const state = await prisma.syncState.findUnique({ where: { id: SYNC_ID } });
  const historical = needsHistoricalBackfill(state, now, opts.mode);
  const floor = historical
    ? new Date(now.getTime() - BACKFILL_WINDOW_MS)
    : new Date((state?.cursor ?? now).getTime() - INCREMENTAL_OVERLAP_MS);
  const floorUnix = Math.floor(floor.getTime() / 1000);
  const resumeIndex = metadataIndex(state?.metadata);
  let pageUntil = state?.backfillUntil ? Math.floor(state.backfillUntil.getTime() / 1000) : undefined;
  const http = opts.client ?? createMissiveClient();
  const fetchBodies = process.env.MISSIVE_FETCH_BODIES !== "false";
  const limit = clampConversationLimit(Number(process.env.MISSIVE_PAGE_LIMIT || 25));
  const result = base({
    ok: true,
    mode: historical ? "backfill" : "incremental",
    since: floor.toISOString(),
    backfillComplete: !historical,
    nextCheckpoint: state?.backfillUntil?.toISOString() ?? null,
  });

  try {
    const ctx = await loadMissiveContext();
    for (let mailboxIndex = resumeIndex; mailboxIndex < mailboxes.length; mailboxIndex += 1) {
      let until = mailboxIndex === resumeIndex ? pageUntil : undefined;
      while (!outOfTime()) {
        const page = await fetchConversationPage(http, mailboxes[mailboxIndex], until, limit);
        if (page.length === 0) {
          until = undefined;
          break;
        }

        let stoppedMidPage = false;
        for (const conversation of page) {
          if (outOfTime()) {
            stoppedMidPage = true;
            break;
          }
          if (conversation.last_activity_at < floorUnix) continue;
          try {
            const imported = await importConversation(http, conversation, ctx, floorUnix, fetchBodies, outOfTime);
            if (imported.partial) {
              stoppedMidPage = true;
              break;
            }
            if (!imported.skipped) {
              result.conversations += 1;
              result.messages += imported.messages;
              if (imported.matched) result.matchedClients += 1;
              else result.unmatched += 1;
            }
          } catch (error) {
            result.errors.push({
              id: conversation.id,
              message: error instanceof Error ? error.message : "Unknown import error",
            });
          }
        }

        if (stoppedMidPage) {
          result.stoppedForBudget = true;
          result.nextCheckpoint = until !== undefined ? new Date(until * 1000).toISOString() : null;
          await persistProgress({
            backfillUntil: until !== undefined ? new Date(until * 1000) : null,
            backfillComplete: !historical,
            lockedAt: null,
            metadata: progressMetadata(result, mailboxIndex, true),
          });
          return result;
        }

        const reachedFloor = pageReachedFloor(page, floorUnix, limit);
        const next = nextPageUntil(page, until);
        if (reachedFloor || next === null) {
          until = undefined;
          break;
        }
        until = next;
        result.nextCheckpoint = new Date(next * 1000).toISOString();
        await persistProgress({
          backfillUntil: new Date(next * 1000),
          backfillComplete: !historical,
          lockedAt: now,
          metadata: progressMetadata(result, mailboxIndex, false),
        });
        if (outOfTime()) {
          result.stoppedForBudget = true;
          await persistProgress({
            backfillUntil: new Date(next * 1000),
            backfillComplete: !historical,
            lockedAt: null,
            metadata: progressMetadata(result, mailboxIndex, true),
          });
          return result;
        }
      }

      if (outOfTime()) {
        result.stoppedForBudget = true;
        result.nextCheckpoint = until !== undefined ? new Date(until * 1000).toISOString() : result.nextCheckpoint;
        await persistProgress({
          backfillUntil: until !== undefined ? new Date(until * 1000) : null,
          backfillComplete: !historical,
          lockedAt: null,
          metadata: progressMetadata(result, mailboxIndex, true),
        });
        return result;
      }
      pageUntil = undefined;
    }

    result.backfillComplete = true;
    result.nextCheckpoint = null;
    result.ok = result.errors.length === 0;
    await persistProgress({
      backfillUntil: null,
      backfillComplete: true,
      cursor: now,
      lockedAt: null,
      metadata: progressMetadata(result, 0, false),
    });
    return result;
  } catch (error) {
    const message = error instanceof MissiveApiError ? error.message : error instanceof Error ? error.message : "Missive sync failed";
    result.ok = false;
    result.reason = message;
    result.errors.push({ message });
    await persistProgress({
      backfillUntil: result.nextCheckpoint ? new Date(result.nextCheckpoint) : null,
      backfillComplete: !historical,
      lockedAt: null,
      metadata: progressMetadata(result, resumeIndex, false),
    }).catch(() => undefined);
    return result;
  } finally {
    await prisma.syncState.update({ where: { id: SYNC_ID }, data: { lockedAt: null } }).catch(() => undefined);
  }
}

export async function importConversation(
  client: MissiveHttp,
  conversation: MissiveConversation,
  ctx: Awaited<ReturnType<typeof loadMissiveContext>>,
  floorUnix: number,
  fetchBodies: boolean,
  outOfTime: () => boolean,
) {
  const existing = await prisma.thread.findUnique({
    where: { platform_externalId: { platform: "missive", externalId: conversation.id } },
    select: { id: true, lastMessageAt: true },
  });
  if (sameConversationActivity(existing?.lastMessageAt, conversation.last_activity_at)) {
    return { skipped: true, partial: false, messages: 0, matched: true };
  }

  const listed = await listConversationMessages(client, conversation.id, floorUnix);
  const known = new Set<string>();
  if (existing) {
    const stored = await prisma.message.findMany({
      where: { threadId: existing.id, platform: "missive" },
      select: { externalId: true },
    });
    for (const message of stored) known.add(message.externalId);
  }
  const fresh = unreadMessageIds(known, listed);
  const hydrated = await hydrateBodies(client, fresh, fetchBodies, outOfTime);
  if (hydrated.partial) {
    if (hydrated.messages.length > 0) {
      await importMissiveConversation(conversation, hydrated.messages, ctx);
    }
    return { skipped: false, partial: true, messages: hydrated.messages.length, matched: false };
  }

  const imported = await importMissiveConversation(conversation, hydrated.messages, ctx);
  if (imported.classification === "client") {
    await writeBackIngest(conversation, imported.clientId, client);
  }
  await prisma.thread.update({
    where: { platform_externalId: { platform: "missive", externalId: conversation.id } },
    data: { lastMessageAt: new Date(conversation.last_activity_at * 1000) },
  });
  return { skipped: false, partial: false, messages: imported.messages, matched: imported.matched };
}

async function hydrateBodies(
  client: MissiveHttp,
  messages: MissiveMessage[],
  fetchBodies: boolean,
  outOfTime: () => boolean,
) {
  if (!fetchBodies) return { messages, partial: false };
  const hydrated: MissiveMessage[] = [];
  for (const message of messages) {
    if (outOfTime()) return { messages: hydrated, partial: true };
    if (message.body) {
      hydrated.push(message);
      continue;
    }
    try {
      const full = await client.get<{ messages?: MissiveMessage | MissiveMessage[] }>(
        `/v1/messages/${encodeURIComponent(message.id)}`,
      );
      const detailed = Array.isArray(full.messages) ? full.messages[0] : full.messages;
      hydrated.push(detailed ? { ...message, ...detailed, id: message.id } : message);
    } catch {
      hydrated.push(message);
    }
  }
  return { messages: hydrated, partial: false };
}

async function fetchConversationPage(
  client: MissiveHttp,
  mailbox: Record<string, string>,
  until: number | undefined,
  limit: number,
) {
  const params = new URLSearchParams({ ...mailbox, limit: String(limit) });
  if (until !== undefined) params.set("until", String(until));
  const data = await client.get<{ conversations?: MissiveConversation[] }>(`/v1/conversations?${params.toString()}`);
  return (data.conversations ?? []).filter((conversation) => conversation?.id);
}

async function persistProgress(data: {
  backfillUntil: Date | null;
  backfillComplete: boolean;
  cursor?: Date;
  lockedAt: Date | null;
  metadata: Prisma.InputJsonValue;
}) {
  await prisma.syncState.update({
    where: { id: SYNC_ID },
    data: {
      backfillUntil: data.backfillUntil,
      backfillComplete: data.backfillComplete,
      ...(data.cursor ? { cursor: data.cursor } : {}),
      lockedAt: data.lockedAt,
      metadata: data.metadata,
    },
  });
}

function progressMetadata(result: MissiveSyncResult, mailboxIndex: number, stoppedForBudget: boolean): Prisma.InputJsonValue {
  return {
    mode: result.mode,
    mailboxIndex,
    stoppedForBudget,
    importedThreads: result.conversations,
    importedMessages: result.messages,
    unmatched: result.unmatched,
    finishedAt: new Date().toISOString(),
  };
}

function metadataIndex(metadata: Prisma.JsonValue | null | undefined) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return 0;
  const index = (metadata as { mailboxIndex?: unknown }).mailboxIndex;
  return typeof index === "number" && index >= 0 ? Math.floor(index) : 0;
}

async function claimLock(now: Date) {
  await prisma.syncState.upsert({
    where: { id: SYNC_ID },
    create: { id: SYNC_ID },
    update: {},
  });
  const claimed = await prisma.syncState.updateMany({
    where: {
      id: SYNC_ID,
      OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_STALE_MS) } }],
    },
    data: { lockedAt: now },
  });
  return claimed.count === 1;
}
