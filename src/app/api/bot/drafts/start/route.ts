import { startBotDraft } from "@/lib/bot/drafts";
import { bearerMatches } from "@/lib/security";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z.object({
  thread_id: z.string().optional(),
  missive_conversation_id: z.string().optional(),
}).refine((value) => value.thread_id || value.missive_conversation_id, { message: "thread_id or missive_conversation_id is required" });

export async function POST(request: Request) {
  const denied = botAuth(request);
  if (denied) return denied;
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const result = await startBotDraft(parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, threadId: result.threadId, already: result.already });
}

function botAuth(request: Request) {
  const key = process.env.INGEST_API_KEY;
  if (!key) return Response.json({ error: "INGEST_API_KEY is not set" }, { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), key)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
