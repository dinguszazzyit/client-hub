import { saveBotDraft } from "@/lib/bot/drafts";
import { OUTBOUND_CHANNELS } from "@/lib/outbound/policy";
import { bearerMatches } from "@/lib/security";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z
  .object({
    thread_id: z.string().optional(),
    missive_conversation_id: z.string().optional(),
    channel: z.enum(OUTBOUND_CHANNELS),
    from_address: z.string().min(1),
    to: z.string().min(1),
    cc: z.array(z.string()).optional(),
    subject: z.string().optional(),
    body: z.string().min(1),
    notes_for_am: z.string().optional(),
    sources: z.array(z.object({ title: z.string().optional(), url: z.string().optional() })).optional(),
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
  const result = await saveBotDraft(parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, threadId: result.threadId }, { status: 201 });
}
