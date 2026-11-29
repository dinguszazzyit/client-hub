import { AdminAnalyticsView } from "@/components/admin-analytics";
import { HubFrame } from "@/components/hub-frame";
import { adminStatus } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getAdminAnalytics } from "@/lib/sla/analytics";
import { parseAnalyticsRange } from "@/lib/sla/range";
import { getSlaSettings } from "@/lib/sla/settings";
import { getViewer } from "@/lib/viewer";
import { forbidden, redirect } from "next/navigation";

export const metadata = { title: "How fast we reply" };

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getViewer();
  if (adminStatus(viewer) === 401) redirect("/login");
  if (adminStatus(viewer) === 403) forbidden();
  const params = await searchParams;
  const settings = await getSlaSettings();
  const range = one(params.range);
  const parsed = parseAnalyticsRange({
    range,
    from: one(params.from),
    to: one(params.to),
    timezone: settings.timezone,
  });
  const amId = one(params.am);
  const clientId = one(params.client);
  const [data, ams, clients] = await Promise.all([
    getAdminAnalytics({
      from: parsed.from,
      to: parsed.to,
      amId: amId || null,
      clientId: clientId || null,
    }),
    prisma.am.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <HubFrame>
      <AdminAnalyticsView
        data={data}
        hours={settings.hours}
        range={parsed.key}
        from={parsed.fromInput}
        to={parsed.toInput}
        amId={amId}
        clientId={clientId}
        ams={ams}
        clients={clients}
      />
    </HubFrame>
  );
}

function one(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || "";
}
