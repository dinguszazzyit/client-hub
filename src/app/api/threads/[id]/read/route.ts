import { canAccessClient, scopeFromViewer } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { markThreadRead } from "@/lib/queries";
import { getViewer } from "@/lib/viewer";

export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (viewer.kind !== "am" && viewer.kind !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const thread = await prisma.thread.findUnique({ where: { id }, select: { id: true, clientId: true } });
  if (!thread?.clientId) return Response.json({ error: "Thread not found" }, { status: 404 });
  if (!canAccessClient(scopeFromViewer(viewer), thread.clientId)) {
    return Response.json({ error: "You can only open threads for your own clients." }, { status: 403 });
  }
  await markThreadRead(viewer.email, thread.id, viewer.amId);
  return Response.json({ ok: true });
}
