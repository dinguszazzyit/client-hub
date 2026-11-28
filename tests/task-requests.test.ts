import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { loadSidebar } from "../src/lib/queries";
import type { MissiveHttp } from "../src/lib/missive/types";
import {
  approveTaskRequest,
  failTaskDraft,
  isStaleTaskDrafting,
  markTaskCreated,
  markTaskFulfillmentFailed,
  openTaskRequest,
  saveTaskRequest,
  startTaskRequest,
  taskCreatedComment,
  viewerCanRequestTask,
} from "../src/lib/tasks/requests";

const prefix = `task-${Date.now()}`;

describe("task requests", () => {
  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: "task_request." } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("treats a 15 minute drafting row as stale", () => {
    const started = new Date(Date.now() - 16 * 60 * 1000);
    expect(isStaleTaskDrafting("drafting", started)).toBe(true);
    expect(isStaleTaskDrafting("drafting", new Date())).toBe(false);
    expect(taskCreatedComment({ title: "Cutdowns", url: "https://app.clickup.com/t/abc", assignee: "Ada" })).toBe(
      "ClickUp task created: Cutdowns https://app.clickup.com/t/abc, assigned to Ada",
    );
  });

  it("limits account managers to their own clients", () => {
    const am = { kind: "am" as const, email: "ada@dingusandzazzy.com", amId: "am", clientIds: ["theirs"] };
    expect(viewerCanRequestTask(am, "theirs")).toBe(true);
    expect(viewerCanRequestTask(am, "other")).toBe(false);
    expect(viewerCanRequestTask({ kind: "admin", email: "ada@dingusandzazzy.com", amId: null }, "other")).toBe(true);
  });

  it("drafts, approves the reply, comments in Missive, and marks the client unread", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Client`, squad: "Test" } });
    const thread = await prisma.thread.create({
      data: { platform: "missive", externalId: `${prefix}-conv`, clientId: client.id, subject: "Need cutdowns", classification: "client" },
    });
    const opened = await openTaskRequest({ threadId: thread.id, requestedBy: "ada@dingusandzazzy.com" });
    expect(opened.ok && opened.already).toBe(false);
    const again = await openTaskRequest({ threadId: thread.id, requestedBy: "bot" });
    expect(again.ok && again.already).toBe(true);

    const id = opened.ok ? opened.id : "";
    const started = await startTaskRequest(id);
    expect(started.ok && started.already).toBe(false);
    const second = await startTaskRequest(id);
    expect(second.ok && second.already).toBe(true);

    const saved = await saveTaskRequest(id, {
      title: "Cutdowns",
      description: "Three sizes",
      deliverables: ["9:16", "1:1"],
      due_date: "2026-12-02",
      priority: "high",
      assignee_type: "person",
      assignee_name: "Ada",
      assignee_email: "ada@dingusandzazzy.com",
      links: [{ label: "Brief", url: "https://drive.example/brief", kind: "brief" }],
      attachments: [{ name: "logo.png", url: "https://drive.example/logo" }],
      notes_for_am: "Confirm the due date",
      reply: {
        channel: "missive_email",
        from_address: "hi@dingusandzazzy.com",
        to: "pat@client.example",
        subject: "On it",
        body: "We'll send the cutdowns Friday.",
      },
    });
    expect(saved.ok).toBe(true);

    const readyFail = await failTaskDraft(id, "too late");
    expect(readyFail.ok && readyFail.taskStatus).toBe("ready");

    const admin = { kind: "admin" as const, email: "ada@dingusandzazzy.com", amId: null };
    const approved = await approveTaskRequest(admin, id, {
      title: "Cutdowns",
      description: "Three sizes, edited",
      deliverables: ["9:16"],
      due_date: "2026-12-03",
      priority: "urgent",
      assignee_type: "person",
      assignee_name: "Ada",
      assignee_email: "ada@dingusandzazzy.com",
      reply: {
        channel: "missive_email",
        from_address: "hi@dingusandzazzy.com",
        to: "pat@client.example",
        subject: "On it",
        body: "We'll send the cutdowns Friday.",
      },
    });
    expect(approved.ok).toBe(true);
    const task = await prisma.taskRequest.findUnique({ where: { id }, include: { outbound: true } });
    expect(task?.status).toBe("approved");
    expect(task?.approvedByEmail).toBe("ada@dingusandzazzy.com");
    expect(task?.approvedAt).toBeTruthy();
    expect(task?.description).toBe("Three sizes, edited");
    expect(task?.outbound?.status).toBe("approved");
    expect(task?.outbound?.source).toBe("bot");
    const audit = await prisma.auditLog.findFirst({ where: { entityId: id, action: "task_request.approved" } });
    expect(audit?.actorEmail).toBe("ada@dingusandzazzy.com");

    const sidebar = await loadSidebar("ada@dingusandzazzy.com", { kind: "all" });
    expect(sidebar.find((item) => item.id === client.id)?.unread).toBe(false);

    await prisma.taskRequest.update({ where: { id }, data: { status: "ready" } });
    const unread = await loadSidebar("ada@dingusandzazzy.com", { kind: "all" });
    expect(unread.find((item) => item.id === client.id)?.unread).toBe(true);
    await prisma.taskRequest.update({ where: { id }, data: { status: "approved" } });

    const posts: unknown[] = [];
    const http: MissiveHttp = {
      async get() {
        return {};
      },
      async post(_path, body) {
        posts.push(body);
        return {};
      },
      async patch() {
        return {};
      },
    };
    const created = await markTaskCreated(id, { clickup_task_id: "cu-1", clickup_url: "https://app.clickup.com/t/cu-1" }, http);
    expect(created.ok).toBe(true);
    const stored = await prisma.taskRequest.findUnique({ where: { id } });
    expect(stored?.status).toBe("created");
    expect(stored?.clickupUrl).toBe("https://app.clickup.com/t/cu-1");
    expect(JSON.stringify(posts)).toContain("ClickUp task created: Cutdowns https://app.clickup.com/t/cu-1, assigned to Ada");
    const duplicate = await markTaskCreated(id, { clickup_task_id: "cu-1", clickup_url: "https://app.clickup.com/t/cu-1" }, http);
    expect(duplicate.ok && duplicate.already).toBe(true);
    expect(posts).toHaveLength(1);
  });

  it("resets a stale drafting request and records a fulfillment failure", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Other`, squad: "Test" } });
    const thread = await prisma.thread.create({
      data: { platform: "quo", externalId: `${prefix}-quo`, clientId: client.id, subject: "Text ask" },
    });
    const opened = await openTaskRequest({ threadId: thread.id, requestedBy: "bot" });
    if (!opened.ok) throw new Error(opened.error);
    await prisma.taskRequest.update({
      where: { id: opened.id },
      data: { status: "drafting", draftingStartedAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    const restarted = await startTaskRequest(opened.id);
    expect(restarted.ok && restarted.already).toBe(false);
    await prisma.taskRequest.update({ where: { id: opened.id }, data: { status: "approved", title: "SMS task", assigneeName: "Bot" } });
    const failed = await markTaskFulfillmentFailed(opened.id, "ClickUp rejected the list");
    expect(failed.ok).toBe(true);
    const row = await prisma.taskRequest.findUnique({ where: { id: opened.id } });
    expect(row?.status).toBe("failed");
    expect(row?.error).toBe("ClickUp rejected the list");
  });
});
