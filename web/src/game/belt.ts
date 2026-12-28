import type { Dir } from '../core/ids';

export interface Tile {
  x: number;
  y: number;
}
export interface PathStep extends Tile {
  dir: Dir;
}

const same = (a: Tile, b: Tile) => a.x === b.x && a.y === b.y;

export function dirBetween(a: Tile, b: Tile): Dir {
  if (b.x > a.x) return 1;
  if (b.x < a.x) return 3;
  return b.y > a.y ? 2 : 0;
}

/**
 * Adds the tile under the pointer to a dragged belt trail. Gaps are filled with an L that keeps the
 * current heading first; reaching a tile already on the trail cuts the trail back to it, so dragging
 * back over the path takes belts off the end.
 */
export function extendTrail(trail: readonly Tile[], to: Tile): Tile[] {
  if (trail.length === 0) return [{ x: to.x, y: to.y }];
  let out = trail.slice();
  const hit = out.findIndex((t) => same(t, to));
  if (hit >= 0) return out.slice(0, hit + 1);

  const last = out[out.length - 1]!;
  const prev = out.length > 1 ? out[out.length - 2]! : null;
  const dx = to.x - last.x;
  const dy = to.y - last.y;
  const heading = prev ? dirBetween(prev, last) : null;
  let horizontalFirst = Math.abs(dx) >= Math.abs(dy);
  if (heading === 1 || heading === 3) horizontalFirst = dx !== 0 || dy === 0;
  else if (heading === 0 || heading === 2) horizontalFirst = dy === 0;

  let cur = last;
  const step = (next: Tile) => {
    const k = out.findIndex((t) => same(t, next));
    if (k >= 0) out = out.slice(0, k + 1);
    else out.push(next);
    cur = next;
  };
  const walkX = () => {
    while (cur.x !== to.x) step({ x: cur.x + Math.sign(to.x - cur.x), y: cur.y });
  };
  const walkY = () => {
    while (cur.y !== to.y) step({ x: cur.x, y: cur.y + Math.sign(to.y - cur.y) });
  };
  if (horizontalFirst) {
    walkX();
    walkY();
  } else {
    walkY();
    walkX();
  }
  return out;
}

/** Each belt points at the next tile; the last keeps the heading, a lone tile uses `fallback`. */
export function beltPath(trail: readonly Tile[], fallback: Dir): PathStep[] {
  const out: PathStep[] = [];
  for (let i = 0; i < trail.length; i++) {
    const t = trail[i]!;
    const next = trail[i + 1];
    const prev = trail[i - 1];
    const dir = next ? dirBetween(t, next) : prev ? dirBetween(prev, t) : fallback;
    out.push({ x: t.x, y: t.y, dir });
  }
  return out;
}

/** Straight drag from `a` to `b` in one move. */
export function dragPath(a: Tile, b: Tile, fallback: Dir): PathStep[] {
  return beltPath(extendTrail([a], b), fallback);
}
