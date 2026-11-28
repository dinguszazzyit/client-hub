import { readJson, requireIngest } from "@/lib/bot/auth";
import { failTaskDraft } from "@/lib/tasks/requests";
import { z } from "zod";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const denied = requireIngest(request);
  if (denied) return denied;
  const parsed = z.object({ id: z.string().min(1), error: z.string().optional() }).safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await failTaskDraft(parsed.data.id, parsed.data.error);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, status: result.taskStatus });
}
