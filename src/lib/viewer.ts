import { resolveViewer, type Viewer } from "@/lib/access";
import { getActor } from "@/lib/session";

export async function getViewer(): Promise<Viewer> {
  const actor = await getActor();
  if (!actor) return { kind: "anonymous" };
  return resolveViewer(actor.email);
}
