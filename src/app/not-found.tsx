import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-paper px-4 text-ink">
      <div className="text-center">
        <h1 className="font-display text-4xl">Not in the hub</h1>
        <p className="mt-2 text-sm text-[#6f675e]">That client or page does not exist.</p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-moss underline">
          Back to the desk
        </Link>
      </div>
    </main>
  );
}
