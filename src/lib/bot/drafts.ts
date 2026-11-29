import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { OUTBOUND_CHANNELS, type OutboundChannel } from "@/lib/outbound/policy";
import { joinAddresses, splitAddresses } from "@/lib/outbound/addresses";
import { threadIsMarked } from "@/lib/triage/marks";
import { syncMissiveDraft } from "@/lib/missive/mirror-draft";
import { revalidateSidebar } from "@/lib/sidebar-cache";

export const DRAFTING_STALE_MS = 15 * 60 * 1000;

export function isStaleDrafting(status: string | null | undefined, startedAt: Date | null | undefined, now = new Date()) {
  if (status !== "drafting" || !startedAt) return false;
  return now.getTime() - startedAt.getTime() >= DRAFTING_STALE_MS;
}

export async function clearStaleDrafting(now = new Date()) {
  const cutoff = new Date(now.getTime() - DRAFTING_STALE_MS);
  await prisma.thread.updateMany({
    where: { draftStatus: "drafting", draftingStartedAt: { lt: cutoff } },
    data: { draftStatus: null, draftingStartedAt: null },
  });
}

export async function resolveBotThread(input: { thread_id?: string; missive_conversation_id?: string }) {
  if (input.thread_id) return prisma.thread.findUnique({ where: { id: input.thread_id } });
  if (input.missive_conversation_id) {
    return prisma.thread.findUnique({
      where: { platform_externalId: { platform: "missive", externalId: input.missive_conversation_id } },
    });
  }
  return null;
}

export async function startBotDraft(input: { thread_id?: string; missive_conversation_id?: string }, now = new Date()) {
  await clearStaleDrafting(now);
  const thread = await resolveBotThread(input);
  if (!thread) return { ok: false as const, status: 404, error: "Thread not found" };
  if (await threadIsMarked(thread.id)) {
    return { ok: false as const, status: 409, error: "This thread is marked as not client mail" };
  }
  if (thread.draftStatus === "drafting" && !isStaleDrafting(thread.draftStatus, thread.draftingStartedAt, now)) {
    return { ok: true as const, status: 200, threadId: thread.id, already: true };
  }
  await prisma.thread.update({
    where: { id: thread.id },
    data: { draftStatus: "drafting", draftingStartedAt: now },
  });
  return { ok: true as const, status: 200, threadId: thread.id, already: false };
}

export async function failBotDraft(input: { thread_id?: string; missive_conversation_id?: string }) {
  const thread = await resolveBotThread(input);
  if (!thread) return { ok: false as const, status: 404, error: "Thread not found" };
  await prisma.thread.update({
    where: { id: thread.id },
    data: { draftStatus: thread.draftStatus === "ready" ? "ready" : null, draftingStartedAt: null },
  });
  return { ok: true as const, status: 200, threadId: thread.id };
}

export async function saveBotDraft(input: {
  thread_id?: string;
  missive_conversation_id?: string;
  channel: OutboundChannel;
  from_address: string;
  to: string | string[];
  cc?: string | string[];
  subject?: string;
  body: string;
  notes_for_am?: string;
  sources?: { title?: string; url?: string }[];
}) {
  if (!OUTBOUND_CHANNELS.includes(input.channel)) {
    return { ok: false as const, status: 400, error: "Unknown channel" };
  }
  const thread = await resolveBotThread(input);
  if (!thread?.clientId) return { ok: false as const, status: 404, error: "Thread not found" };
  if (await threadIsMarked(thread.id)) {
    return { ok: false as const, status: 409, error: "This thread is marked as not client mail" };
  }
  const toAddress = joinAddresses(splitAddresses(input.to));
  const cc = splitAddresses(input.cc);
  const existing = await prisma.outboundMessage.findFirst({
    where: { threadId: thread.id, source: "bot", status: "draft" },
    orderBy: { createdAt: "desc" },
  });
  const data = {
    channel: input.channel,
    fromAddress: input.from_address,
    toAddress,
    cc,
    subject: input.subject,
    body: input.body,
    status: "draft" as const,
    source: "bot" as const,
    notesForAm: input.notes_for_am,
    sources: (input.sources ?? []) as Prisma.InputJsonValue,
    originalBody: input.body,
  };
  const row = existing
    ? await prisma.outboundMessage.update({ where: { id: existing.id }, data })
    : await prisma.outboundMessage.create({ data: { ...data, threadId: thread.id, clientId: thread.clientId } });
  await prisma.thread.update({
    where: { id: thread.id },
    data: { draftStatus: "ready", draftingStartedAt: null },
  });
  await syncMissiveDraft(row.id);
  revalidateSidebar();
  return { ok: true as const, status: existing ? 200 : 201, id: row.id, threadId: thread.id };
}
