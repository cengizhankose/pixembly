export interface Limit {
  /** Seconds that must pass between two starts of the same sound. */
  minGap: number;
  /** Instances of the same sound that may ring at once. */
  maxVoices: number;
}

/** Decides cheaply whether a sound may start; rejected events cost no audio nodes. */
export class VoiceLimiter<K extends string> {
  private readonly last = new Map<K, number>();
  private readonly ends = new Map<K, number[]>();

  constructor(
    private readonly limits: Readonly<Record<K, Limit>>,
    private readonly maxTotal: number,
  ) {}

  /** `exempt` sounds ignore the shared cap (rare, important cues) but still obey their own limit. */
  tryStart(key: K, now: number, duration: number, exempt = false): boolean {
    const limit = this.limits[key];
    const last = this.last.get(key);
    if (last !== undefined && now - last < limit.minGap) return false;
    const ends = this.prune(key, now);
    if (ends.length >= limit.maxVoices) return false;
    if (!exempt && this.active(now) >= this.maxTotal) return false;
    ends.push(now + duration);
    this.last.set(key, now);
    return true;
  }

  active(now: number): number {
    let n = 0;
    for (const key of this.ends.keys()) n += this.prune(key, now).length;
    return n;
  }

  reset(): void {
    this.last.clear();
    this.ends.clear();
  }

  private prune(key: K, now: number): number[] {
    let ends = this.ends.get(key);
    if (!ends) {
      ends = [];
      this.ends.set(key, ends);
      return ends;
    }
    let w = 0;
    for (const end of ends) if (end > now) ends[w++] = end;
    ends.length = w;
    return ends;
  }
}
