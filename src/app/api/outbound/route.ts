import { getViewer } from "@/lib/viewer";
import { queueOutbound } from "@/lib/outbound/queue";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z
  .object({
    clientId: z.string().trim().min(1),
    threadId: z.string().trim().min(1),
    body: z.string().trim().min(1).max(20_000),
    subject: z.string().trim().max(500).optional(),
    fromAddress: z.string().trim().max(320).optional(),
    action: z.enum(["draft", "approve"]),
  })
  .strict();

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Invalid message", issues: parsed.error.flatten() }, { status: 400 });
  const result = await queueOutbound({ viewer, ...parsed.data });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id, outboundStatus: result.outboundStatus, channel: result.channel }, { status: 201 });
}
