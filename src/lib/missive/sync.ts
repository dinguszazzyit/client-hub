import { prisma } from "@/lib/prisma";
import { createMissiveClient, MissiveApiError } from "@/lib/missive/client";
import { importMissiveConversation, loadMissiveContext } from "@/lib/missive/import";
import { listConversationMessages, listConversationsSince, mailboxFiltersFromEnv } from "@/lib/missive/paginate";
import type { MissiveHttp, MissiveMessage } from "@/lib/missive/types";

const LOCK_MS = 30 * 60 * 1000;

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
};

export async function syncMissive(opts: {
  mode: "backfill" | "incremental";
  client?: MissiveHttp;
  now?: Date;
}): Promise<MissiveSyncResult> {
  const now = opts.now ?? new Date();
  const empty = (partial: Partial<MissiveSyncResult>): MissiveSyncResult => ({
    ok: partial.ok ?? true,
    skipped: partial.skipped ?? false,
    reason: partial.reason,
    mode: opts.mode,
    conversations: 0,
    messages: 0,
    matchedClients: 0,
    unmatched: 0,
    errors: partial.errors ?? [],
    since: now.toISOString(),
    until: now.toISOString(),
  });

  if (!process.env.MISSIVE_API_TOKEN?.trim() && !opts.client) {
    return empty({
      ok: true,
      skipped: true,
      reason: "MISSIVE_API_TOKEN is not set. Missive sync was skipped.",
    });
  }

  let mailboxes: Record<string, string>[];
  try {
    mailboxes = mailboxFiltersFromEnv();
  } catch (error) {
    return empty({
      ok: false,
      reason: error instanceof Error ? error.message : "Missing Missive mailbox filter",
    });
  }

  const claimed = await claimLock(now);
  if (!claimed) {
    return empty({ ok: true, skipped: true, reason: "Another Missive sync is already running" });
  }

  try {
    const since = await resolveSince(opts.mode, now);
    const http = opts.client ?? createMissiveClient();
    const fetchBodies = process.env.MISSIVE_FETCH_BODIES !== "false";
    const ctx = await loadMissiveContext();
    const result = empty({ ok: true });
    result.since = since.toISOString();
    const sinceUnix = Math.floor(since.getTime() / 1000);

    for (const mailbox of mailboxes) {
      const conversations = await listConversationsSince(http, { mailbox, sinceUnix });
      for (const conversation of conversations) {
        try {
          const listed = await listConversationMessages(http, conversation.id, sinceUnix);
          const messages = fetchBodies ? await hydrateBodies(http, listed) : listed;
          const imported = await importMissiveConversation(conversation, messages, ctx);
          result.conversations += 1;
          result.messages += imported.messages;
          if (imported.matched) result.matchedClients += 1;
          else result.unmatched += 1;
        } catch (error) {
          result.errors.push({
            id: conversation.id,
            message: error instanceof Error ? error.message : "Unknown import error",
          });
        }
      }
    }

    if (result.errors.length === 0) {
      await prisma.syncState.update({
        where: { id: "missive" },
        data: {
          cursor: now,
          metadata: {
            mode: opts.mode,
            conversations: result.conversations,
            messages: result.messages,
            unmatched: result.unmatched,
            finishedAt: now.toISOString(),
          },
        },
      });
    }
    result.ok = result.errors.length === 0;
    return result;
  } catch (error) {
    const message = error instanceof MissiveApiError ? error.message : error instanceof Error ? error.message : "Missive sync failed";
    return empty({ ok: false, reason: message, errors: [{ message }] });
  } finally {
    await prisma.syncState.update({ where: { id: "missive" }, data: { lockedAt: null } }).catch(() => undefined);
  }
}

async function resolveSince(mode: "backfill" | "incremental", now: Date) {
  if (mode === "backfill") return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const state = await prisma.syncState.findUnique({ where: { id: "missive" } });
  if (!state?.cursor) return new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  return new Date(state.cursor.getTime() - 6 * 60 * 60 * 1000);
}

async function claimLock(now: Date) {
  await prisma.syncState.upsert({
    where: { id: "missive" },
    create: { id: "missive" },
    update: {},
  });
  const claimed = await prisma.syncState.updateMany({
    where: {
      id: "missive",
      OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_MS) } }],
    },
    data: { lockedAt: now },
  });
  return claimed.count === 1;
}

async function hydrateBodies(client: MissiveHttp, messages: MissiveMessage[]) {
  const hydrated: MissiveMessage[] = [];
  for (const message of messages) {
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
  return hydrated;
}
