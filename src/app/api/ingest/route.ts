import { handleIngest } from "@/lib/ingest/handle";
import { ingestSchema } from "@/lib/ingest/schema";
import { bearerMatches } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.INGEST_API_KEY;
  if (!secret) {
    return Response.json({ error: "INGEST_API_KEY is not set" }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const text = await request.text();
  if (text.length > 600_000) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = ingestSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid message", issues: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await handleIngest(parsed.data);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({
      ok: true,
      messageId: result.messageId,
      threadId: result.threadId,
      clientId: result.clientId,
      upserted: result.upserted,
    });
  } catch (error) {
    console.error("ingest failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Could not store message" }, { status: 500 });
  }
}
