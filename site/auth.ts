import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** `value.expiry.signature`; `use` keeps a player cookie from ever passing as an inbox cookie. */
export function seal(secret: string, use: string, value: string, expires: number): string {
  const body = `${value}.${expires}`;
  return `${body}.${createHmac('sha256', secret).update(`${use}:${body}`).digest('base64url')}`;
}

/** The sealed value, or null when it was changed, belongs to another use, or is out of date. */
export function unseal(secret: string, use: string, sealed: string | undefined, now: number): string | null {
  const [value, expires, signature, extra] = (sealed ?? '').split('.');
  if (!value || !expires || !signature || extra !== undefined || !(Number(expires) > now)) return null;
  return same(seal(secret, use, value, Number(expires)), sealed!) ? value : null;
}

/** Constant time, whatever the lengths. */
export function same(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** Fixed windows in memory: enough for one instance, and forgotten on restart. */
export class Limiter {
  private readonly hits = new Map<string, { n: number; until: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string, now: number): boolean {
    if (this.hits.size > 10_000) for (const [k, h] of this.hits) if (h.until <= now) this.hits.delete(k);
    const h = this.hits.get(key);
    if (!h || h.until <= now) {
      this.hits.set(key, { n: 1, until: now + this.windowMs });
      return true;
    }
    h.n++;
    return h.n <= this.max;
  }
}
