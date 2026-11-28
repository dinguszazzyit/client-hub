import { failBotDraft } from "@/lib/bot/drafts";
import { bearerMatches } from "@/lib/security";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z
  .object({
    thread_id: z.string().optional(),
    missive_conversation_id: z.string().optional(),
  })
  .refine((value) => value.thread_id || value.missive_conversation_id, { message: "thread id required" });

export async function POST(request: Request) {
  const key = process.env.INGEST_API_KEY;
  if (!key) return Response.json({ error: "INGEST_API_KEY is not set" }, { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), key)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  let json: unknown = null;
  try {
    json = await request.json();
  } catch {
    json = null;
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await failBotDraft(parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, threadId: result.threadId });
}
