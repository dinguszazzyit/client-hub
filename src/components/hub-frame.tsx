import { signOut } from "@/auth";
import { Shell } from "@/components/shell";
import { scopeFromViewer } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { devBypassEnabled } from "@/lib/env";
import { hasSampleMessages, loadSidebar } from "@/lib/queries";
import { redirect } from "next/navigation";
import { Suspense } from "react";

export async function HubFrame({ children }: { children?: React.ReactNode }) {
  const viewer = await getViewer();
  if (viewer.kind === "anonymous") redirect("/login");
  if (viewer.kind === "unassigned") {
    return (
      <main className="grid min-h-screen place-items-center bg-paper px-6 text-ink">
        <div className="max-w-md text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Dingus &amp; Zazzy</p>
          <h1 className="mt-2 font-display text-4xl">Ask an admin to assign you</h1>
          <p className="mt-3 text-sm text-[#6f675e]">
            {viewer.email} is signed in, but there is no account-manager record for that address yet.
          </p>
        </div>
      </main>
    );
  }
  const actor = { email: viewer.email, name: viewer.email };
  const scope = scopeFromViewer(viewer);
  const [clients, sample] = await Promise.all([loadSidebar(actor.email, scope), hasSampleMessages(scope)]);
  const bypass = devBypassEnabled();

  return (
    <Suspense fallback={<div className="h-screen bg-paper" />}>
      <Shell
        clients={clients}
        actor={actor}
        devBypass={bypass}
        hasSample={sample}
        isAdmin={viewer.kind === "admin"}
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
