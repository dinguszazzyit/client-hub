import { requireIngest } from "@/lib/bot/auth";
import { claimTaskCreating } from "@/lib/tasks/requests";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const { id } = await params;
  const result = await claimTaskCreating(id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, status: result.taskStatus, already: "already" in result ? result.already : false });
}
