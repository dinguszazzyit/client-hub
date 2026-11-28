import { readJson, requireIngest } from "@/lib/bot/auth";
import { taskDraftSchema } from "@/lib/tasks/schema";
import { saveTaskRequest } from "@/lib/tasks/requests";
import { z } from "zod";

export const runtime = "nodejs";

const schema = taskDraftSchema.extend({ id: z.string().min(1) });

export async function POST(request: Request) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const { id, ...draft } = parsed.data;
  const result = await saveTaskRequest(id, draft);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, outboundId: result.outboundId });
}
