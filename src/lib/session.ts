import { auth } from "@/auth";
import { allowedEmailDomain, devBypassEnabled, emailAllowed } from "@/lib/env";

export type Actor = { email: string; name: string };

export async function getActor(): Promise<Actor | null> {
  if (devBypassEnabled()) {
    const domain = allowedEmailDomain() || "dingusandzazzy.com";
    return { email: `dev@${domain}`, name: "Dev account" };
  }
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !emailAllowed(email)) return null;
  return { email, name: session.user?.name || email };
}
