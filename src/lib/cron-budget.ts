/** One cron invocation should finish in about a minute, then the next run resumes from the checkpoint. */
export const CRON_TOTAL_BUDGET_MS = 55_000;

/** Missive's slice. The manual sync script still uses its own longer default. */
export const MISSIVE_CRON_BUDGET_MS = 25_000;

/** Quo's slice. It must not consume the whole invocation. */
export const QUO_CRON_BUDGET_MS = 25_000;

export function remainingSlice(elapsedMs: number, sliceMs: number, totalMs = CRON_TOTAL_BUDGET_MS) {
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  return Math.max(0, Math.min(sliceMs, totalMs - elapsed));
}
