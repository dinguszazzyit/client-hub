import { getViewer } from "@/lib/viewer";
import { openTaskRequest, viewerCanRequestTask } from "@/lib/tasks/requests";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer.kind !== "am" && viewer.kind !== "admin") {
    return Response.json({ error: "Ask an admin to assign you." }, { status: 403 });
  }
  const parsed = z.object({ threadId: z.string().min(1), clientId: z.string().min(1) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const thread = await prisma.thread.findUnique({ where: { id: parsed.data.threadId } });
  if (!thread || thread.clientId !== parsed.data.clientId || !viewerCanRequestTask(viewer, parsed.data.clientId)) {
    return Response.json({ error: "Thread not found" }, { status: 404 });
  }
  const result = await openTaskRequest({ threadId: thread.id, requestedBy: viewer.email });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, status: result.taskStatus, already: result.already }, { status: result.already ? 200 : 201 });
}
