import { canApproveClient } from "@/lib/access";
import { syncMissiveDraft } from "@/lib/missive/mirror-draft";
import { prisma } from "@/lib/prisma";
import { getViewer } from "@/lib/viewer";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z.object({ outboundId: z.string().trim().min(1) }).strict();

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (viewer.kind !== "am" && viewer.kind !== "admin") {
    return Response.json({ error: "Ask an admin to assign you to a client." }, { status: 403 });
  }
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Draft not found" }, { status: 400 });
  const row = await prisma.outboundMessage.findUnique({ where: { id: parsed.data.outboundId }, select: { id: true, clientId: true, status: true } });
  if (!row || row.status !== "draft") return Response.json({ error: "Draft not found" }, { status: 404 });
  if (!canApproveClient(viewer, row.clientId)) {
    return Response.json({ error: "You can only sync drafts for your own clients." }, { status: 403 });
  }
  const result = await syncMissiveDraft(row.id);
  if (result.status === "failed") return Response.json({ error: result.error || "Missive sync failed", status: result.status }, { status: 200 });
  return Response.json({ ok: true, status: result.status });
}
