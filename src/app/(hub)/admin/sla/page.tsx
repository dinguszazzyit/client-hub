import { SlaSettingsForm } from "@/components/sla-settings-form";
import { HubFrame } from "@/components/hub-frame";
import { adminStatus } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getSlaSettings } from "@/lib/sla/settings";
import { getViewer } from "@/lib/viewer";
import { forbidden, redirect } from "next/navigation";

export const metadata = { title: "Reply window" };

export default async function SlaSettingsPage() {
  const viewer = await getViewer();
  if (adminStatus(viewer) === 401) redirect("/login");
  if (adminStatus(viewer) === 403) forbidden();
  const [settings, ams, clients] = await Promise.all([
    getSlaSettings(),
    prisma.am.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <HubFrame>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-10">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Admins</p>
        <h1 className="mt-1 font-display text-4xl text-ink">Reply window</h1>
        <p className="mb-7 mt-2 text-[15px] leading-relaxed text-[#6f675e]">
          How long we aim to send a first reply. A client’s own window wins over their account manager’s window. If neither is set, the studio default applies. Changes show on the dashboards right away.
        </p>
        <SlaSettingsForm settings={settings} ams={ams} clients={clients} />
      </div>
    </HubFrame>
  );
}
