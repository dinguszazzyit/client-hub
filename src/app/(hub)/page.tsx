import { DashboardView } from "@/components/dashboard-view";
import { HubFrame } from "@/components/hub-frame";
import { scopeFromViewer } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getReplyDesk } from "@/lib/sla/desk";
import { getViewer } from "@/lib/viewer";
import { redirect } from "next/navigation";

export default async function DashboardPage() {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") redirect("/login");
  if (viewer.kind === "unassigned") return <HubFrame />;
  const [desk, am] = await Promise.all([
    getReplyDesk(scopeFromViewer(viewer)),
    viewer.amId ? prisma.am.findUnique({ where: { id: viewer.amId }, select: { name: true } }) : Promise.resolve(null),
  ]);
  const name = am?.name.split(" ")[0] || viewer.email.split("@")[0];
  const eyebrow = viewer.kind === "admin" ? `Studio desk · ${name}` : `Your desk · ${name}`;
  return (
    <HubFrame>
      <DashboardView desk={desk} eyebrow={eyebrow} />
    </HubFrame>
  );
}
