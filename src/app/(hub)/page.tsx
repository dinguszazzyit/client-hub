import { DashboardView } from "@/components/dashboard-view";
import { HubFrame } from "@/components/hub-frame";
import { scopeFromViewer } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { getDashboard } from "@/lib/queries";
import { redirect } from "next/navigation";

export default async function DashboardPage() {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") redirect("/login");
  if (viewer.kind === "unassigned") return <HubFrame />;
  const data = await getDashboard(scopeFromViewer(viewer));
  return (
    <HubFrame>
      <DashboardView
        clientCount={data.clientCount}
        messageCount={data.messageCount}
        awaitingCount={data.awaitingCount}
        awaiting={data.awaiting}
        byClient={data.byClient}
        byAm={data.byAm}
        sampleCount={data.sampleCount}
      />
    </HubFrame>
  );
}
