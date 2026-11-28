import { readJson, requireIngest } from "@/lib/bot/auth";
import { markTaskFulfillmentFailed } from "@/lib/tasks/requests";
import { z } from "zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const { id } = await params;
  const parsed = z.object({ error: z.string().min(1) }).safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await markTaskFulfillmentFailed(id, parsed.data.error);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id });
}
