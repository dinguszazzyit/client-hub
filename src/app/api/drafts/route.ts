import { canAccessClient, scopeFromViewer } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { draftRequestSchema } from "@/lib/ingest/schema";
import { createMissiveDraft } from "@/lib/missive/create-draft";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (viewer.kind === "unassigned") return Response.json({ error: "Ask an admin to assign you to a client." }, { status: 403 });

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

  if (!canAccessClient(scopeFromViewer(viewer), parsed.data.clientId)) {
    return Response.json({ error: "You can only draft for clients assigned to you." }, { status: 403 });
  }

  const result = await createMissiveDraft({
    actorEmail: viewer.email,
    actorName: viewer.email,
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
