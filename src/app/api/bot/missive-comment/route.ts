import { resolveBotThread } from "@/lib/bot/drafts";
import { postMissiveComment } from "@/lib/missive/writeback";
import { bearerMatches } from "@/lib/security";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z
  .object({
    thread_id: z.string().optional(),
    missive_conversation_id: z.string().optional(),
    text: z.string().min(1).max(5000),
  })
  .refine((value) => value.thread_id || value.missive_conversation_id, { message: "thread id required" });

export async function POST(request: Request) {
  const key = process.env.INGEST_API_KEY;
  if (!key) return Response.json({ error: "INGEST_API_KEY is not set" }, { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), key)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const thread = await resolveBotThread(parsed.data);
  if (!thread || thread.platform !== "missive") return Response.json({ error: "Missive thread not found" }, { status: 404 });
  try {
    await postMissiveComment(thread.externalId, parsed.data.text);
  } catch (error) {
    console.error("missive comment failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Missive comment failed" }, { status: 502 });
  }
  return Response.json({ ok: true });
}
