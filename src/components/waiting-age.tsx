export function WaitingAge({ week, ten }: { week: number; ten: number }) {
  return (
    <p className="mt-4 text-sm text-[#6f675e]" data-testid="waiting-age">
      Waiting 7+ days: <strong className="font-semibold text-ink">{week}</strong>
      <span className="mx-2 text-[#cfc4b6]">·</span>
      Waiting 10+ days: <strong className="font-semibold text-ink">{ten}</strong>
      <span className="mt-1 block text-xs text-[#8a8175]">Calendar days since the client wrote. The 10-day threads are included in the 7-day count.</span>
    </p>
  );
}
