import { readJson, requireIngest } from "@/lib/bot/auth";
import { markTaskCreated } from "@/lib/tasks/requests";
import { z } from "zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const { id } = await params;
  const parsed = z.object({ clickup_task_id: z.string().min(1), clickup_url: z.string().url() }).safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await markTaskCreated(id, parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, already: result.already });
}
