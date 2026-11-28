import { draftRequestSchema } from "@/lib/ingest/schema";
import { createMissiveDraft } from "@/lib/missive/create-draft";
import { getActor } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = draftRequestSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid draft", issues: parsed.error.flatten() }, { status: 400 });
  }

  const result = await createMissiveDraft({
    actorEmail: actor.email,
    actorName: actor.name,
    ...parsed.data,
  });
  if (!result.ok) {
    return Response.json({ error: result.error, draftId: "draftId" in result ? result.draftId : undefined }, { status: result.status });
  }
  return Response.json(
    {
      ok: true,
      draftId: result.draftId,
      externalId: result.externalId,
      sourceUrl: result.sourceUrl,
      fromAddress: result.fromAddress,
      sent: false,
    },
    { status: 201 },
  );
}
