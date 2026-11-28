export const MISSIVE_MIN_INTERVAL_MS = 200;
export const MISSIVE_WINDOW_MS = 15 * 60 * 1000;
export const MISSIVE_MAX_IN_WINDOW = 900;

export function computeWaitMs(
  now: number,
  timestamps: number[],
  opts: { minIntervalMs: number; windowMs: number; maxInWindow: number } = {
    minIntervalMs: MISSIVE_MIN_INTERVAL_MS,
    windowMs: MISSIVE_WINDOW_MS,
    maxInWindow: MISSIVE_MAX_IN_WINDOW,
  },
) {
  const windowed = timestamps.filter((stamp) => now - stamp < opts.windowMs).sort((a, b) => a - b);
  const sinceLast = windowed.length ? now - windowed[windowed.length - 1] : Number.POSITIVE_INFINITY;
  const intervalWait = sinceLast >= opts.minIntervalMs ? 0 : opts.minIntervalMs - sinceLast;
  const windowWait =
    windowed.length >= opts.maxInWindow ? Math.max(0, opts.windowMs - (now - windowed[0])) : 0;
  return { waitMs: Math.max(intervalWait, windowWait), windowed };
}

export class MissiveRateLimiter {
  private timestamps: number[] = [];

  constructor(private sleep: (ms: number) => Promise<void> = defaultSleep) {}

  async acquire(now = Date.now()) {
    for (;;) {
      const decision = computeWaitMs(now, this.timestamps);
      this.timestamps = decision.windowed;
      if (decision.waitMs <= 0) {
        this.timestamps.push(now);
        return;
      }
      await this.sleep(decision.waitMs);
      now = Date.now();
    }
  }
}

function defaultSleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function clampConversationLimit(value: number) {
  if (!Number.isFinite(value)) return 25;
  return Math.min(50, Math.max(2, Math.floor(value)));
}
