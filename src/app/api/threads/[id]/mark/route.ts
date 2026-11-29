import { getViewer } from "@/lib/viewer";
import { clearThreadMark, isMarkKind, setThreadMark } from "@/lib/triage/marks";

export const runtime = "nodejs";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const kind = typeof json === "object" && json && "kind" in json ? String((json as { kind: unknown }).kind) : "";
  if (!isMarkKind(kind)) return Response.json({ error: "Choose promotion, notification, or irrelevant." }, { status: 400 });
  const result = await setThreadMark(viewer, id, kind);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({
    ok: true,
    kind: result.mark.kind,
    markedByEmail: result.mark.markedByEmail,
    markedAt: result.mark.markedAt.toISOString(),
  });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const result = await clearThreadMark(viewer, id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true });
}
