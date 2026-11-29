import { prisma } from "@/lib/prisma";
import { missiveConfigured } from "@/lib/env";
import { createMissiveClient, MissiveApiError } from "@/lib/missive/client";
import { assertDraftWillNotSend, buildMissiveDraftPayload, draftRecipients, extractDraftResult } from "@/lib/missive/draft";
import { configuredFallbackAddress, replyFromName, resolveDraftFrom } from "@/lib/missive/reply-from";
import type { MissiveHttp } from "@/lib/missive/types";
import { splitAddresses } from "@/lib/outbound/addresses";
import { plainTextToHtml, replySubject } from "@/lib/text";

export type MirrorResult = { status: "synced" | "failed" | "skipped" | "removed"; error?: string };

type MirrorDeps = { client?: MissiveHttp; now?: Date };

export async function syncMissiveDraft(outboundId: string, deps: MirrorDeps = {}): Promise<MirrorResult> {
  try {
    return await syncMissiveDraftInner(outboundId, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Missive draft sync failed";
    try {
      await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: message, missiveSyncedAt: deps.now ?? new Date() });
    } catch {
      // The Hub draft is already saved. A bookkeeping failure must not surface.
    }
    return { status: "failed", error: message };
  }
}

export async function removeMissiveDraft(outboundId: string, deps: MirrorDeps = {}): Promise<MirrorResult> {
  if (process.env.VITEST && !deps.client) return { status: "skipped" };
  try {
    const row = await prisma.outboundMessage.findUnique({ where: { id: outboundId } });
    if (!row) return { status: "skipped" };
    if (!row.missiveDraftId) {
      await record(outboundId, { missiveSyncStatus: row.missiveSyncStatus === "synced" ? "removed" : row.missiveSyncStatus, missiveSyncError: null });
      return { status: "removed" };
    }
    const deleted = await deleteMissiveDraft(row.missiveDraftId, deps.client);
    if (!deleted.ok) {
      await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: deleted.error, missiveSyncedAt: deps.now ?? new Date() });
      return { status: "failed", error: deleted.error };
    }
    await record(outboundId, {
      missiveDraftId: null,
      missiveSyncStatus: "removed",
      missiveSyncError: null,
      missiveSyncedAt: deps.now ?? new Date(),
    });
    return { status: "removed" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not remove the Missive draft";
    try {
      await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: message });
    } catch {
      // The Hub draft is already saved.
    }
    return { status: "failed", error: message };
  }
}

export async function backfillMissiveDrafts(limit = 40, deps: MirrorDeps = {}) {
  const open = await prisma.outboundMessage.findMany({
    where: { status: "draft", channel: "missive_email", thread: { platform: "missive", mark: { is: null } } },
    select: { id: true },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  const leftover = await prisma.outboundMessage.findMany({
    where: { status: { in: ["discarded", "sent", "approved", "sending", "failed"] }, missiveDraftId: { not: null } },
    select: { id: true },
    take: limit,
  });
  let synced = 0;
  let failed = 0;
  let removed = 0;
  for (const row of open) {
    const result = await syncMissiveDraft(row.id, deps);
    if (result.status === "synced") synced += 1;
    else if (result.status === "failed") failed += 1;
  }
  for (const row of leftover) {
    const result = await removeMissiveDraft(row.id, deps);
    if (result.status === "removed") removed += 1;
    else if (result.status === "failed") failed += 1;
  }
  return { synced, failed, removed, considered: open.length + leftover.length };
}

async function syncMissiveDraftInner(outboundId: string, deps: MirrorDeps): Promise<MirrorResult> {
  if (process.env.VITEST && !deps.client) return { status: "skipped" };
  const row = await prisma.outboundMessage.findUnique({
    where: { id: outboundId },
    include: { thread: { include: { messages: true, mark: true } } },
  });
  if (!row) return { status: "skipped" };
  if (row.status !== "draft") return removeMissiveDraft(outboundId, deps);
  if (row.thread.platform !== "missive" || row.channel !== "missive_email") {
    await record(outboundId, { missiveSyncStatus: "skipped", missiveSyncError: null });
    return { status: "skipped" };
  }
  if (row.thread.mark) {
    if (row.missiveDraftId) return removeMissiveDraft(outboundId, deps);
    await record(outboundId, { missiveSyncStatus: "skipped", missiveSyncError: null });
    return { status: "skipped" };
  }

  const known = await prisma.thread.findMany({
    where: { clientId: row.clientId, replyFromAddress: { not: null } },
    select: { replyFromAddress: true },
    distinct: ["replyFromAddress"],
  });
  const resolved = resolveDraftFrom({
    threadReplyFrom: row.thread.replyFromAddress,
    requestedFrom: row.fromAddress,
    knownAliases: known.flatMap((item) => (item.replyFromAddress ? [item.replyFromAddress] : [])),
    fallback: configuredFallbackAddress(),
  });
  if (!resolved.ok) {
    await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: resolved.error, missiveSyncedAt: deps.now ?? new Date() });
    return { status: "failed", error: resolved.error };
  }

  const to = addresses(row.toAddress);
  const cc = splitAddresses(row.cc).map((address) => ({ address }));
  const recipients = to.length > 0 ? to : draftRecipients(row.thread.messages);
  if (recipients.length === 0) {
    const error = "This thread has no recipient address to draft to.";
    await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: error, missiveSyncedAt: deps.now ?? new Date() });
    return { status: "failed", error };
  }

  if (!missiveConfigured() && !deps.client) {
    const error = "MISSIVE_API_TOKEN is not set";
    await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: error, missiveSyncedAt: deps.now ?? new Date() });
    return { status: "failed", error };
  }

  if (row.missiveDraftId) {
    const deleted = await deleteMissiveDraft(row.missiveDraftId, deps.client);
    if (!deleted.ok) {
      await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: deleted.error, missiveSyncedAt: deps.now ?? new Date() });
      return { status: "failed", error: deleted.error };
    }
    await record(outboundId, { missiveDraftId: null });
  }

  const am = await prisma.am.findUnique({ where: { email: resolved.address } });
  const payload = buildMissiveDraftPayload({
    subject: row.subject?.trim() || replySubject(row.thread.subject),
    bodyHtml: plainTextToHtml(row.body),
    from: {
      address: resolved.address,
      name: replyFromName(resolved.address, {
        fallbackAddress: configuredFallbackAddress(),
        fallbackName: process.env.MISSIVE_FROM_NAME,
        amName: am?.name,
      }),
    },
    to: recipients,
    cc,
    conversationId: row.thread.externalId,
    organizationId: process.env.MISSIVE_ORGANIZATION_ID?.trim() || undefined,
  });
  assertDraftWillNotSend(payload.drafts);

  const client = deps.client ?? createMissiveClient();
  const response = await client.post<unknown>("/v1/drafts", payload);
  const extracted = extractDraftResult(response);
  if (!extracted.externalId) {
    const error = "Missive did not return a draft id. Nothing was sent.";
    await record(outboundId, { missiveSyncStatus: "failed", missiveSyncError: error, missiveSyncedAt: deps.now ?? new Date() });
    return { status: "failed", error };
  }
  await record(outboundId, {
    missiveDraftId: extracted.externalId,
    missiveSyncStatus: "synced",
    missiveSyncError: null,
    missiveSyncedAt: deps.now ?? new Date(),
  });
  return { status: "synced" };
}

function addresses(value: string) {
  return splitAddresses(value).map((address) => ({ address }));
}

async function deleteMissiveDraft(draftId: string, client?: MissiveHttp): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!missiveConfigured() && !client) return { ok: false, error: "MISSIVE_API_TOKEN is not set" };
  const http = client ?? createMissiveClient();
  if (!http.delete) return { ok: false, error: "This Missive client cannot delete drafts" };
  try {
    await http.delete(`/v1/drafts/${encodeURIComponent(draftId)}`);
    return { ok: true };
  } catch (error) {
    if (error instanceof MissiveApiError && error.status === 404) return { ok: true };
    return { ok: false, error: error instanceof Error ? error.message : "Could not delete the Missive draft" };
  }
}

async function record(
  id: string,
  data: {
    missiveDraftId?: string | null;
    missiveSyncStatus?: string | null;
    missiveSyncError?: string | null;
    missiveSyncedAt?: Date | null;
  },
) {
  await prisma.outboundMessage.update({ where: { id }, data });
}
