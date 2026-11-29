import { cache } from "react";
import { resolveViewer, type Viewer } from "@/lib/access";
import { getActor } from "@/lib/session";

/** One lookup per request, shared by the hub layout and the page. */
export const getViewer = cache(async (): Promise<Viewer> => {
  const actor = await getActor();
  if (!actor) return { kind: "anonymous" };
  return resolveViewer(actor.email);
});
