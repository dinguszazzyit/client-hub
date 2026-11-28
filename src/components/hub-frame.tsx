import { signOut } from "@/auth";
import { Shell } from "@/components/shell";
import { devBypassEnabled } from "@/lib/env";
import { hasSampleMessages, loadSidebar } from "@/lib/queries";
import { getActor } from "@/lib/session";
import { redirect } from "next/navigation";
import { Suspense } from "react";

export async function HubFrame({ children }: { children: React.ReactNode }) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [clients, sample] = await Promise.all([loadSidebar(actor.email), hasSampleMessages()]);
  const bypass = devBypassEnabled();

  return (
    <Suspense fallback={<div className="h-screen bg-paper" />}>
      <Shell
        clients={clients}
        actor={actor}
        devBypass={bypass}
        hasSample={sample}
        accountSlot={bypass ? null : <SignOutButton />}
      >
        {children}
      </Shell>
    </Suspense>
  );
}

function SignOutButton() {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/login" });
      }}
    >
      <button type="submit" className="rounded-full border border-line px-3 py-1.5 text-xs hover:bg-white">
        Sign out
      </button>
    </form>
  );
}
