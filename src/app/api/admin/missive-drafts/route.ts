import { adminStatus } from "@/lib/access";
import { backfillMissiveDrafts } from "@/lib/missive/mirror-draft";
import { getViewer } from "@/lib/viewer";

export const runtime = "nodejs";

export async function POST() {
  const viewer = await getViewer();
  const status = adminStatus(viewer);
  if (status !== 200) return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
  const result = await backfillMissiveDrafts();
  return Response.json(result);
}
