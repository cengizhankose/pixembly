/** Fixed-window counters in memory; a restart forgets them, which is fine for abuse limits. */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private sweptAt = 0;

  constructor(private readonly now: () => number) {}

  /** Counts one hit; returns 0 when allowed, otherwise seconds until the window resets. */
  hit(bucket: string, limit: number, windowMs: number): number {
    const t = this.now();
    if (t - this.sweptAt > 60_000) this.sweep(t);
    const w = this.windows.get(bucket);
    if (!w || w.resetAt <= t) {
      this.windows.set(bucket, { count: 1, resetAt: t + windowMs });
      return 0;
    }
    if (w.count >= limit) return Math.max(1, Math.ceil((w.resetAt - t) / 1000));
    w.count++;
    return 0;
  }

  private sweep(t: number): void {
    this.sweptAt = t;
    for (const [k, w] of this.windows) if (w.resetAt <= t) this.windows.delete(k);
  }
}
