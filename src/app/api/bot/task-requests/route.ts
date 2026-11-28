import { readJson, requireIngest } from "@/lib/bot/auth";
import { openTaskRequest, listTaskRequests, resolveBotTaskThread, TASK_STATUSES, type TaskStatus } from "@/lib/tasks/requests";
import { z } from "zod";

export const runtime = "nodejs";

const createSchema = z
  .object({
    thread_id: z.string().optional(),
    missive_conversation_id: z.string().optional(),
  })
  .refine((value) => value.thread_id || value.missive_conversation_id, { message: "thread id required" });

export async function GET(request: Request) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const status = new URL(request.url).searchParams.get("status");
  if (!status || !TASK_STATUSES.includes(status as TaskStatus)) {
    return Response.json({ error: "status is required" }, { status: 400 });
  }
  const requests = await listTaskRequests(status as TaskStatus);
  return Response.json({ ok: true, requests });
}

export async function POST(request: Request) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const parsed = createSchema.safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const thread = await resolveBotTaskThread(parsed.data);
  if (!thread) return Response.json({ error: "Thread not found" }, { status: 404 });
  const result = await openTaskRequest({ threadId: thread.id, requestedBy: "bot" });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, already: result.already, status: result.taskStatus }, { status: result.already ? 200 : 201 });
}
