import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Viewer } from "@/lib/access";
import { canAccessClient, scopeFromViewer } from "@/lib/access";
import { DRAFTING_STALE_MS } from "@/lib/bot/drafts";
import { resolveBotThread } from "@/lib/bot/drafts";
import { postMissiveComment } from "@/lib/missive/writeback";
import type { MissiveHttp } from "@/lib/missive/types";
import { OUTBOUND_CHANNELS, type OutboundChannel } from "@/lib/outbound/policy";

export const TASK_STATUSES = ["requested", "drafting", "ready", "approved", "creating", "created", "failed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const LINK_KINDS = ["drive", "asset", "brief", "other"] as const;

const OPEN_STATUSES: TaskStatus[] = ["requested", "drafting", "ready", "approved", "creating"];

export type TaskLink = { label: string; url: string; kind: (typeof LINK_KINDS)[number] };
export type TaskAttachment = { name: string; url: string };
export type TaskSource = { title?: string; url?: string };

export type TaskReplyInput = {
  channel: OutboundChannel;
  from_address: string;
  to: string;
  cc?: string[];
  subject?: string;
  body: string;
};

export type TaskDraftInput = {
  title: string;
  description: string;
  deliverables?: string[];
  due_date?: string | null;
  priority?: TaskPriority | null;
  assignee_type: "person" | "bot";
  assignee_name?: string | null;
  assignee_email?: string | null;
  bot_id?: string | null;
  clickup_list?: { name?: string | null; id?: string | null } | null;
  links?: TaskLink[];
  attachments?: TaskAttachment[];
  notes_for_am?: string | null;
  sources?: TaskSource[];
  reply?: TaskReplyInput | null;
};

export function taskCreatedComment(input: { title: string; url: string; assignee: string }) {
  return `ClickUp task created: ${input.title} ${input.url}, assigned to ${input.assignee}`;
}

export function isStaleTaskDrafting(status: string, startedAt: Date | null | undefined, now = new Date()) {
  if (status !== "drafting" || !startedAt) return false;
  return now.getTime() - startedAt.getTime() >= DRAFTING_STALE_MS;
}

export async function clearStaleTaskDrafting(now = new Date()) {
  const cutoff = new Date(now.getTime() - DRAFTING_STALE_MS);
  await prisma.taskRequest.updateMany({
    where: { status: "drafting", draftingStartedAt: { lt: cutoff } },
    data: { status: "requested", draftingStartedAt: null },
  });
}

export async function openTaskRequest(input: { threadId: string; requestedBy: string }) {
  const thread = await prisma.thread.findUnique({ where: { id: input.threadId } });
  if (!thread?.clientId) return { ok: false as const, status: 404, error: "Thread not found" };
  const existing = await prisma.taskRequest.findFirst({
    where: { threadId: thread.id, status: { in: OPEN_STATUSES } },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return { ok: true as const, status: 200, id: existing.id, already: true, taskStatus: existing.status, clientId: thread.clientId };
  const row = await prisma.taskRequest.create({
    data: { threadId: thread.id, clientId: thread.clientId, requestedBy: input.requestedBy, status: "requested" },
  });
  return { ok: true as const, status: 201, id: row.id, already: false, taskStatus: row.status, clientId: thread.clientId };
}

export function viewerCanRequestTask(viewer: Viewer, clientId: string) {
  if (viewer.kind !== "am" && viewer.kind !== "admin") return false;
  return canAccessClient(scopeFromViewer(viewer), clientId);
}

export async function listTaskRequests(status: TaskStatus) {
  await clearStaleTaskDrafting();
  const rows = await prisma.taskRequest.findMany({
    where: { status },
    orderBy: { updatedAt: "asc" },
    take: 50,
    include: {
      client: { select: { id: true, name: true } },
      outbound: true,
      thread: {
        select: {
          id: true,
          subject: true,
          platform: true,
          externalId: true,
          messages: {
            orderBy: { sentAt: "desc" },
            take: 8,
            select: { direction: true, senderName: true, senderAddress: true, sentAt: true, bodyText: true },
          },
        },
      },
    },
  });
  return rows.map(serializeTaskRequest);
}

export async function startTaskRequest(id: string, now = new Date()) {
  await clearStaleTaskDrafting(now);
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (await prisma.threadMark.findUnique({ where: { threadId: row.threadId }, select: { id: true } })) {
    return { ok: false as const, status: 409, error: "This thread is marked as not client mail" };
  }
  if (row.status === "drafting" && !isStaleTaskDrafting(row.status, row.draftingStartedAt, now)) {
    return { ok: true as const, status: 200, id: row.id, already: true };
  }
  if (row.status !== "requested" && row.status !== "failed" && row.status !== "drafting") {
    return { ok: false as const, status: 409, error: `Cannot start a task in status ${row.status}` };
  }
  await prisma.taskRequest.update({
    where: { id },
    data: { status: "drafting", draftingStartedAt: now, error: null },
  });
  return { ok: true as const, status: 200, id, already: false };
}

export async function saveTaskRequest(id: string, input: TaskDraftInput) {
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (row.status !== "requested" && row.status !== "drafting" && row.status !== "ready") {
    return { ok: false as const, status: 409, error: `Cannot save a task in status ${row.status}` };
  }
  if (input.reply && !OUTBOUND_CHANNELS.includes(input.reply.channel)) {
    return { ok: false as const, status: 400, error: "Unknown channel" };
  }
  const outboundId = await upsertReply(row.threadId, row.clientId, row.outboundId, input.reply);
  await prisma.taskRequest.update({
    where: { id },
    data: { ...draftData(input), outboundId, status: "ready", draftingStartedAt: null, error: null },
  });
  return { ok: true as const, status: 200, id, outboundId };
}

export async function failTaskDraft(id: string, error?: string) {
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (row.status === "ready") return { ok: true as const, status: 200, id, taskStatus: "ready" as const };
  if (row.status === "created" || row.status === "approved" || row.status === "creating") {
    return { ok: false as const, status: 409, error: `Cannot fail a task in status ${row.status}` };
  }
  await prisma.taskRequest.update({
    where: { id },
    data: { status: "failed", draftingStartedAt: null, error: error?.trim() || "failed" },
  });
  return { ok: true as const, status: 200, id, taskStatus: "failed" as const };
}

export async function approveTaskRequest(viewer: Viewer, id: string, input: TaskDraftInput) {
  if (viewer.kind !== "am" && viewer.kind !== "admin") {
    return { ok: false as const, status: 403, error: "You can only approve tasks for your clients." };
  }
  const row = await prisma.taskRequest.findUnique({ where: { id }, include: { outbound: true } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (!viewerCanRequestTask(viewer, row.clientId)) {
    return { ok: false as const, status: 403, error: "You can only approve tasks for your clients." };
  }
  if (row.status !== "ready") return { ok: false as const, status: 409, error: `Cannot approve a task in status ${row.status}` };
  const now = new Date();
  const outboundId = input.reply
    ? await upsertReply(row.threadId, row.clientId, row.outboundId, input.reply)
    : row.outboundId;
  if (outboundId) {
    await prisma.outboundMessage.updateMany({
      where: { id: outboundId, status: "draft" },
      data: {
        status: "approved",
        approvedByEmail: viewer.email,
        approvedAt: now,
        ...(input.reply
          ? {
              body: input.reply.body,
              subject: input.reply.subject,
              fromAddress: input.reply.from_address,
              toAddress: input.reply.to,
              cc: input.reply.cc ?? [],
            }
          : {}),
      },
    });
  }
  await prisma.taskRequest.update({
    where: { id },
    data: {
      ...draftData(input),
      outboundId,
      status: "approved",
      approvedByEmail: viewer.email,
      approvedAt: now,
      draftingStartedAt: null,
      error: null,
    },
  });
  await prisma.auditLog.create({
    data: {
      action: "task_request.approved",
      actorEmail: viewer.email,
      entityType: "task_request",
      entityId: id,
      metadata: { clientId: row.clientId, threadId: row.threadId, outboundId, approvedAt: now.toISOString() },
    },
  });
  return { ok: true as const, status: 200, id, outboundId };
}

export async function discardTaskRequest(viewer: Viewer, id: string) {
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (viewer.kind !== "am" && viewer.kind !== "admin") {
    return { ok: false as const, status: 403, error: "You can only discard tasks for your clients." };
  }
  if (!viewerCanRequestTask(viewer, row.clientId)) {
    return { ok: false as const, status: 403, error: "You can only discard tasks for your clients." };
  }
  if (row.status === "created" || row.status === "creating") {
    return { ok: false as const, status: 409, error: "This task is already being created." };
  }
  await prisma.taskRequest.delete({ where: { id } });
  if (row.outboundId) {
    await prisma.outboundMessage.deleteMany({ where: { id: row.outboundId, status: "draft" } });
  }
  await prisma.auditLog.create({
    data: {
      action: "task_request.discarded",
      actorEmail: viewer.email,
      entityType: "task_request",
      entityId: id,
      metadata: { clientId: row.clientId, threadId: row.threadId },
    },
  });
  return { ok: true as const, status: 200 };
}

export async function claimTaskCreating(id: string) {
  const claimed = await prisma.taskRequest.updateMany({
    where: { id, status: "approved" },
    data: { status: "creating" },
  });
  if (claimed.count === 1) return { ok: true as const, status: 200, id, taskStatus: "creating" as const };
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (row.status === "creating") return { ok: true as const, status: 200, id, taskStatus: "creating" as const, already: true };
  return { ok: false as const, status: 409, error: `Cannot create a task in status ${row.status}` };
}

export async function markTaskCreated(
  id: string,
  input: { clickup_task_id: string; clickup_url: string },
  http?: MissiveHttp,
) {
  const row = await prisma.taskRequest.findUnique({ where: { id }, include: { thread: true } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  if (row.status === "created" && row.clickupTaskId === input.clickup_task_id) {
    return { ok: true as const, status: 200, id, already: true };
  }
  if (row.status !== "approved" && row.status !== "creating") {
    return { ok: false as const, status: 409, error: `Cannot mark a task created from status ${row.status}` };
  }
  await prisma.taskRequest.update({
    where: { id },
    data: { status: "created", clickupTaskId: input.clickup_task_id, clickupUrl: input.clickup_url, error: null },
  });
  const assignee = row.assigneeName || row.assigneeEmail || row.botId || "unassigned";
  const text = taskCreatedComment({ title: row.title || "Untitled task", url: input.clickup_url, assignee });
  if (row.thread.platform === "missive" && row.thread.externalId) {
    try {
      await postMissiveComment(row.thread.externalId, text, http);
    } catch (error) {
      console.error("missive task comment failed", row.thread.externalId, error instanceof Error ? error.message : error);
    }
  }
  await prisma.auditLog.create({
    data: {
      action: "task_request.created",
      actorEmail: "system@dingusandzazzy.com",
      entityType: "task_request",
      entityId: id,
      metadata: { clickupTaskId: input.clickup_task_id, clickupUrl: input.clickup_url },
    },
  });
  return { ok: true as const, status: 200, id, already: false };
}

export async function markTaskFulfillmentFailed(id: string, error: string) {
  const updated = await prisma.taskRequest.updateMany({
    where: { id, status: { in: ["approved", "creating"] } },
    data: { status: "failed", error: error.trim() || "failed" },
  });
  if (updated.count === 1) return { ok: true as const, status: 200, id };
  const row = await prisma.taskRequest.findUnique({ where: { id } });
  if (!row) return { ok: false as const, status: 404, error: "Task request not found" };
  return { ok: false as const, status: 409, error: `Cannot fail a task in status ${row.status}` };
}

export async function resolveBotTaskThread(input: { thread_id?: string; missive_conversation_id?: string }) {
  return resolveBotThread(input);
}

function draftData(input: TaskDraftInput) {
  return {
    title: input.title.trim(),
    description: input.description,
    deliverables: (input.deliverables ?? []) as Prisma.InputJsonValue,
    dueDate: parseDueDate(input.due_date),
    priority: input.priority ?? null,
    assigneeType: input.assignee_type,
    assigneeName: emptyToNull(input.assignee_name),
    assigneeEmail: emptyToNull(input.assignee_email)?.toLowerCase() ?? null,
    botId: emptyToNull(input.bot_id),
    clickupListName: emptyToNull(input.clickup_list?.name),
    clickupListId: emptyToNull(input.clickup_list?.id),
    links: (input.links ?? []) as Prisma.InputJsonValue,
    attachments: (input.attachments ?? []) as Prisma.InputJsonValue,
    notesForAm: emptyToNull(input.notes_for_am),
    sources: (input.sources ?? []) as Prisma.InputJsonValue,
  };
}

async function upsertReply(threadId: string, clientId: string, outboundId: string | null, reply: TaskReplyInput | null | undefined) {
  if (!reply) return outboundId;
  if (outboundId) {
    const existing = await prisma.outboundMessage.findUnique({ where: { id: outboundId } });
    if (existing && existing.status === "draft") {
      await prisma.outboundMessage.update({
        where: { id: outboundId },
        data: {
          channel: reply.channel,
          fromAddress: reply.from_address,
          toAddress: reply.to,
          cc: reply.cc ?? [],
          subject: reply.subject,
          body: reply.body,
          source: "bot",
        },
      });
      return outboundId;
    }
  }
  const created = await prisma.outboundMessage.create({
    data: {
      threadId,
      clientId,
      channel: reply.channel,
      fromAddress: reply.from_address,
      toAddress: reply.to,
      cc: reply.cc ?? [],
      subject: reply.subject,
      body: reply.body,
      status: "draft",
      source: "bot",
    },
  });
  return created.id;
}

function parseDueDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function emptyToNull(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

type ListedTask = {
  id: string;
  status: string;
  requestedBy: string;
  createdAt: Date;
  updatedAt: Date;
  title: string | null;
  description: string | null;
  deliverables: Prisma.JsonValue | null;
  dueDate: Date | null;
  priority: string | null;
  assigneeType: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  botId: string | null;
  clickupListName: string | null;
  clickupListId: string | null;
  links: Prisma.JsonValue | null;
  attachments: Prisma.JsonValue | null;
  notesForAm: string | null;
  sources: Prisma.JsonValue | null;
  clickupTaskId: string | null;
  clickupUrl: string | null;
  error: string | null;
  approvedByEmail: string | null;
  approvedAt: Date | null;
  client: { id: string; name: string };
  thread: {
    id: string;
    subject: string | null;
    platform: string;
    externalId: string;
    messages: { direction: string; senderName: string | null; senderAddress: string | null; sentAt: Date; bodyText: string | null }[];
  };
  outbound: {
    id: string;
    status: string;
    channel: string;
    fromAddress: string;
    toAddress: string;
    cc: Prisma.JsonValue | null;
    subject: string | null;
    body: string;
  } | null;
};

export function serializeTaskRequest(row: ListedTask) {
  return {
    id: row.id,
    status: row.status,
    requested_by: row.requestedBy,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    title: row.title,
    description: row.description,
    deliverables: stringList(row.deliverables),
    due_date: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
    priority: row.priority,
    assignee_type: row.assigneeType,
    assignee_name: row.assigneeName,
    assignee_email: row.assigneeEmail,
    bot_id: row.botId,
    clickup_list: { name: row.clickupListName, id: row.clickupListId },
    links: jsonList(row.links) as TaskLink[],
    attachments: jsonList(row.attachments) as TaskAttachment[],
    notes_for_am: row.notesForAm,
    sources: jsonList(row.sources) as TaskSource[],
    clickup_task_id: row.clickupTaskId,
    clickup_url: row.clickupUrl,
    error: row.error,
    approved_by: row.approvedByEmail,
    approved_at: row.approvedAt?.toISOString() ?? null,
    client: row.client,
    thread: {
      id: row.thread.id,
      subject: row.thread.subject,
      platform: row.thread.platform,
      external_id: row.thread.externalId,
      missive_conversation_id: row.thread.platform === "missive" ? row.thread.externalId : null,
    },
    messages: row.thread.messages.map((message) => ({
      direction: message.direction,
      sender_name: message.senderName,
      sender_address: message.senderAddress,
      sent_at: message.sentAt.toISOString(),
      body: (message.bodyText || "").slice(0, 800),
    })),
    reply: row.outbound
      ? {
          id: row.outbound.id,
          status: row.outbound.status,
          channel: row.outbound.channel,
          from_address: row.outbound.fromAddress,
          to: row.outbound.toAddress,
          cc: Array.isArray(row.outbound.cc) ? row.outbound.cc.filter((item): item is string => typeof item === "string") : [],
          subject: row.outbound.subject,
          body: row.outbound.body,
        }
      : null,
  };
}

function stringList(value: Prisma.JsonValue | null) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function jsonList(value: Prisma.JsonValue | null) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => Boolean(item) && typeof item === "object" && !Array.isArray(item));
}
