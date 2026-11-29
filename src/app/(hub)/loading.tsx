export default function HubLoading() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse px-4 py-8 md:px-10" aria-busy="true" aria-live="polite">
      <div className="h-3 w-24 rounded bg-[#e4d9cb]" />
      <div className="mt-3 h-10 w-64 rounded bg-[#e4d9cb]" />
      <div className="mt-3 h-4 w-full max-w-xl rounded bg-[#efe6da]" />
      <div className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-28 rounded-2xl border border-line bg-card" />
        ))}
      </div>
      <div className="mt-8 h-40 rounded-2xl border border-line bg-card" />
    </div>
  );
}
