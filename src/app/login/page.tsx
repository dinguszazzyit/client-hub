import { signIn, googleAuthConfigured } from "@/auth";
import { allowedEmailDomain, devBypassEnabled } from "@/lib/env";
import Link from "next/link";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const callback = Array.isArray(params.callbackUrl) ? params.callbackUrl[0] : params.callbackUrl;
  const callbackUrl = callback && callback.startsWith("/") ? callback : "/";
  const domain = allowedEmailDomain();
  const bypass = devBypassEnabled();

  return (
    <main className="grid min-h-screen place-items-center bg-espresso px-4 text-[#f6f1ea]">
      <div className="w-full max-w-md">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e7c08a]">Dingus &amp; Zazzy</p>
        <h1 className="mt-2 font-display text-4xl">Client Hub</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#d9d0c6]">
          One timeline for every client conversation. Sign in with a Google account
          {domain ? ` on @${domain}` : ""}. Messages are never sent from this hub.
        </p>
        {error === "AccessDenied" ? (
          <p className="mt-4 rounded-xl bg-[#9c4638]/30 px-3 py-2 text-sm">That Google account is outside the allowed domain.</p>
        ) : null}
        {error && error !== "AccessDenied" ? (
          <p className="mt-4 rounded-xl bg-[#9c4638]/30 px-3 py-2 text-sm">Sign-in failed. Try again.</p>
        ) : null}
        {googleAuthConfigured ? (
          <form
            className="mt-6"
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: callbackUrl });
            }}
          >
            <button type="submit" className="w-full rounded-full bg-[#f6f1ea] px-4 py-2.5 text-sm font-medium text-espresso">
              Continue with Google
            </button>
          </form>
        ) : (
          <p className="mt-6 rounded-xl border border-white/10 px-3 py-3 text-sm text-[#d9d0c6]">
            Google sign-in is not configured. Set AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, and ALLOWED_EMAIL_DOMAIN.
          </p>
        )}
        {bypass ? (
          <p className="mt-4 text-sm text-[#e7c08a]">
            Dev auth bypass is on. <Link href="/" className="underline">Open the hub</Link>.
          </p>
        ) : null}
      </div>
    </main>
  );
}
