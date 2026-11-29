import { HubFrame } from "@/components/hub-frame";

export const dynamic = "force-dynamic";

export default function HubLayout({ children }: { children: React.ReactNode }) {
  return <HubFrame>{children}</HubFrame>;
}
