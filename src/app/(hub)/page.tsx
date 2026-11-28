import { DashboardView } from "@/components/dashboard-view";
import { HubFrame } from "@/components/hub-frame";
import { getDashboard } from "@/lib/queries";

export default async function DashboardPage() {
  const data = await getDashboard();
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
