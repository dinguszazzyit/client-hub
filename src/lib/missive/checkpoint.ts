import type { MissiveConversation } from "@/lib/missive/types";

/** Stop the sync this long before Vercel Hobby's 300s cap so we can commit and unlock. */
export const SYNC_BUDGET_MS = 240_000;

/** A lock older than this is leftover from a killed invocation. pg_cron runs every 5 minutes. */
export const LOCK_STALE_MS = 6 * 60 * 1000;

export const BACKFILL_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
export const INCREMENTAL_OVERLAP_MS = 6 * 60 * 60 * 1000;

/** Cursor newer than this, with no checkpoint, means the mailbox is already caught up. */
export const CAUGHT_UP_MS = 36 * 60 * 60 * 1000;

export function sameConversationActivity(stored: Date | null | undefined, lastActivityAt: number) {
  if (!stored || !Number.isFinite(lastActivityAt)) return false;
  return Math.floor(stored.getTime() / 1000) === lastActivityAt;
}

/**
 * Missive paginates newest-first. The next `until` is the oldest last_activity_at
 * on this page, minus one second when every row shares that timestamp so the walk cannot stick.
 */
export function nextPageUntil(conversations: { last_activity_at: number }[], previousUntil?: number) {
  if (conversations.length === 0) return null;
  const oldest = conversations.reduce(
    (min, conversation) => Math.min(min, conversation.last_activity_at),
    Number.POSITIVE_INFINITY,
  );
  if (!Number.isFinite(oldest)) return null;
  const allSame = conversations.every((conversation) => conversation.last_activity_at === conversations[0]?.last_activity_at);
  const next = allSame ? oldest - 1 : oldest;
  if (previousUntil !== undefined && next >= previousUntil) return null;
  return next;
}

export function needsHistoricalBackfill(
  state: { backfillComplete: boolean; backfillUntil: Date | null; cursor: Date | null } | null,
  now: Date,
  mode: "backfill" | "incremental",
) {
  if (mode === "backfill" && state?.backfillComplete && !state.backfillUntil) return true;
  if (!state) return true;
  if (state.backfillUntil && !state.backfillComplete) return true;
  if (state.backfillComplete) return false;
  if (!state.cursor) return true;
  return state.cursor.getTime() < now.getTime() - CAUGHT_UP_MS;
}

export function unreadMessageIds(knownIds: Set<string>, messages: { id: string }[]) {
  return messages.filter((message) => message.id && !knownIds.has(message.id));
}

export function pageReachedFloor(conversations: MissiveConversation[], floorUnix: number, limit: number) {
  if (conversations.length === 0) return true;
  if (conversations.some((conversation) => conversation.last_activity_at < floorUnix)) return true;
  return conversations.length < limit;
}
