import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-paper px-6 text-ink">
      <div className="max-w-md text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Dingus &amp; Zazzy</p>
        <h1 className="mt-2 font-display text-4xl">Admins only</h1>
        <p className="mt-3 text-sm text-[#6f675e]">That page is for admins. The reply window and the studio numbers stay off everyone else’s desk.</p>
        <Link href="/" className="mt-5 inline-block text-sm font-semibold text-brass">
          Back to what needs an answer
        </Link>
      </div>
    </main>
  );
}
