/** Quo allows about 10 requests per second per API key. */
export const QUO_MIN_INTERVAL_MS = 100;

export class QuoRateLimiter {
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    readonly intervalMs = QUO_MIN_INTERVAL_MS,
    readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    readonly now: () => number = Date.now,
  ) {}

  async acquire() {
    const wait = this.last + this.intervalMs - this.now();
    if (wait > 0) await this.sleep(wait);
    this.last = this.now();
  }
}
