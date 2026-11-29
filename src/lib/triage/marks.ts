import { Prisma } from "@prisma/client";
import { canAccessClient, scopeFromViewer, type Viewer } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { type MarkKind } from "@/lib/triage/kinds";
import { removeMissiveDraft } from "@/lib/missive/mirror-draft";
import { revalidateSidebar } from "@/lib/sidebar-cache";

export { MARK_KINDS, MARK_LABEL, isMarkKind, type MarkKind } from "@/lib/triage/kinds";

/** Client mail that still counts. `alias` is a fixed SQL identifier, never user input. */
export function countableClientThread(alias: "t" | "threads" = "t") {
  const table = Prisma.raw(alias);
  return Prisma.sql`COALESCE(${table}.classification, 'client') = 'client' AND NOT EXISTS (SELECT 1 FROM thread_marks tm WHERE tm.thread_id = ${table}.id)`;
}

export async function setThreadMark(viewer: Viewer, threadId: string, kind: MarkKind) {
  const allowed = await assertCanMark(viewer, threadId);
  if (!allowed.ok) return allowed;
  const mark = await prisma.threadMark.upsert({
    where: { threadId },
    create: { threadId, kind, markedByEmail: allowed.email },
    update: { kind, markedByEmail: allowed.email, markedAt: new Date() },
  });
  const drafts = await prisma.outboundMessage.findMany({
    where: { threadId, status: "draft" },
    select: { id: true, missiveDraftId: true },
  });
  for (const draft of drafts) {
    if (draft.missiveDraftId) await removeMissiveDraft(draft.id);
    else await prisma.outboundMessage.update({ where: { id: draft.id }, data: { missiveSyncStatus: "skipped", missiveSyncError: null } });
  }
  revalidateSidebar();
  return { ok: true as const, mark };
}

export async function clearThreadMark(viewer: Viewer, threadId: string) {
  const allowed = await assertCanMark(viewer, threadId);
  if (!allowed.ok) return allowed;
  await prisma.threadMark.deleteMany({ where: { threadId } });
  revalidateSidebar();
  return { ok: true as const };
}

async function assertCanMark(viewer: Viewer, threadId: string) {
  if (viewer.kind !== "am" && viewer.kind !== "admin") {
    return { ok: false as const, status: 403, error: "Ask an admin to assign you to a client." };
  }
  const thread = await prisma.thread.findUnique({ where: { id: threadId }, select: { id: true, clientId: true } });
  if (!thread?.clientId) return { ok: false as const, status: 404, error: "Thread not found" };
  if (!canAccessClient(scopeFromViewer(viewer), thread.clientId)) {
    return { ok: false as const, status: 403, error: "You can only mark threads for your own clients." };
  }
  return { ok: true as const, thread, email: viewer.email };
}

export async function threadIsMarked(threadId: string) {
  const mark = await prisma.threadMark.findUnique({ where: { threadId }, select: { id: true } });
  return Boolean(mark);
}
