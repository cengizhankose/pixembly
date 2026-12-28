import { TICKS_PER_SECOND } from '../core/ids';

const UNITS = ['', 'k', 'M', 'B', 'T', 'Q'] as const;

/** 12.4k, 1.52M, 999, -3.1k. Three significant digits above a thousand. */
export function short(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  let v = Math.abs(n);
  if (v < 1000) {
    const r = v < 10 && !Number.isInteger(v) ? Math.round(v * 10) / 10 : Math.round(v);
    if (r < 1000) return sign + String(r);
    v = r;
  }
  let u = 0;
  while (v >= 1000 && u < UNITS.length - 1) {
    v /= 1000;
    u++;
  }
  let s = v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2);
  if (Number(s) >= 1000 && u < UNITS.length - 1) {
    u++;
    s = (Number(s) / 1000).toFixed(2);
  }
  if (s.includes('.')) s = s.replace(/\.?0+$/, '');
  return sign + s + UNITS[u];
}

export function perMinute(n: number): string {
  return `${n >= 0 ? '+' : ''}${short(n)}/min`;
}

/** 0:42, 12:05, 1:02:09 */
export function duration(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function percent(x: number): string {
  return `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;
}

export function rgb(c: number): string {
  return `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;
}
