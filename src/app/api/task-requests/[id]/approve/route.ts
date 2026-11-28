import { getViewer } from "@/lib/viewer";
import { approveTaskRequest } from "@/lib/tasks/requests";
import { taskDraftSchema } from "@/lib/tasks/schema";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const viewer = await getViewer();
  const { id } = await params;
  const parsed = taskDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await approveTaskRequest(viewer, id, parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, outboundId: result.outboundId });
}
