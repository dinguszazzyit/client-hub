import { getViewer } from "@/lib/viewer";
import { discardTaskRequest } from "@/lib/tasks/requests";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const viewer = await getViewer();
  const { id } = await params;
  const result = await discardTaskRequest(viewer, id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true });
}
