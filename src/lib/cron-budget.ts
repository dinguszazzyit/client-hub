/** Combined cron stays under Vercel's 300s kill, with room to commit and unlock. */
export const CRON_TOTAL_BUDGET_MS = 240_000;

/** Missive's slice of that budget. The manual sync script still uses the longer default. */
export const MISSIVE_CRON_BUDGET_MS = 120_000;

/** Quo's slice. It must not consume the whole invocation. */
export const QUO_CRON_BUDGET_MS = 100_000;

export function remainingSlice(elapsedMs: number, sliceMs: number, totalMs = CRON_TOTAL_BUDGET_MS) {
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  return Math.max(0, Math.min(sliceMs, totalMs - elapsed));
}
