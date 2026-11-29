import { adminStatus } from "@/lib/access";
import { getAdminAnalytics } from "@/lib/sla/analytics";
import { parseAnalyticsRange } from "@/lib/sla/range";
import { getSlaSettings } from "@/lib/sla/settings";
import { getViewer } from "@/lib/viewer";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const viewer = await getViewer();
  const status = adminStatus(viewer);
  if (status !== 200) return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
  const url = new URL(request.url);
  const settings = await getSlaSettings();
  const range = parseAnalyticsRange({
    range: url.searchParams.get("range") ?? undefined,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    timezone: settings.timezone,
  });
  const data = await getAdminAnalytics({
    from: range.from,
    to: range.to,
    amId: url.searchParams.get("am") || null,
    clientId: url.searchParams.get("client") || null,
  });
  return Response.json({
    range: range.key,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    replies: data.replies,
    onTime: data.onTime,
    medianMinutes: data.medianMinutes,
    averageMinutes: data.averageMinutes,
    overdueNow: data.overdueNow,
    drafts: data.drafts,
    taskRequests: data.taskRequests,
  });
}
