import type { Core } from '../core/core';
import { DX, DY, Kind, MAP_H, MAP_W, Op, type Dir } from '../core/ids';
import { beltPath, type PathStep, type Tile } from './belt';
import type { Command, UndoAction } from './undo';

/**
 * Which way a new building faces, worked out from its neighbours. Mirrors which edges take and give items in
 * `core/sim/belts.blood` (`sm_entry`, `sm_feeds`) and `core/sim/machines.blood` (`sm_accept`, `sm_outputs_to`).
 */

/** What placement needs to know about the building on a tile. `shape` 1 marks a tunnel exit. */
export interface Piece {
  kind: Kind;
  dir: Dir;
  shape: number;
}
export type Lookup = (x: number, y: number) => Piece | null;

/** The building covering `x, y` in `core`, or null. */
export function pieceAt(core: Core, x: number, y: number): Piece | null {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
  const b = core.buildings(x, y, x, y);
  return b.length > 0 ? { kind: b[2]! as Kind, dir: b[3]! as Dir, shape: b[4]! } : null;
}

const SIDES: readonly Dir[] = [0, 1, 2, 3];
const opp = (d: Dir): Dir => ((d + 2) % 4) as Dir;
const next = (t: Tile, d: Dir): Tile => ({ x: t.x + DX[d], y: t.y + DY[d] });
const isMachine = (k: Kind): boolean => k >= Kind.furnace && k <= Kind.vat;

/** Kinds that face along the flow they are placed in: 1x1, with an input and an output side. */
export function followsFlow(kind: Kind): boolean {
  return kind === Kind.belt || kind === Kind.express || kind === Kind.splitter || kind === Kind.sorter || kind === Kind.tunnel || isMachine(kind);
}

/** Does `p` put items out toward direction `toward`? */
export function outputsToward(p: Piece, toward: Dir): boolean {
  switch (p.kind) {
    case Kind.belt:
    case Kind.express:
    case Kind.extractor:
      return p.dir === toward;
    case Kind.tunnel:
      return p.shape === 1 && p.dir === toward;
    case Kind.splitter:
    case Kind.sorter:
      return toward !== opp(p.dir);
    default:
      return isMachine(p.kind) && p.dir === toward;
  }
}

/** Does `p` take items in through its `edge`? A Steam Drive counts whatever the item. */
export function takesFrom(p: Piece, edge: Dir): boolean {
  switch (p.kind) {
    case Kind.belt:
    case Kind.express:
      return edge !== p.dir;
    case Kind.tunnel:
      return p.shape === 0 && edge === opp(p.dir);
    case Kind.splitter:
    case Kind.sorter:
      return edge === opp(p.dir);
    case Kind.extractor:
      return false;
    default:
      return isMachine(p.kind) ? edge !== p.dir : true;
  }
}

/**
 * The way a building at `t` continues the flow of a neighbour that puts items into `t`. A belt, splitter, sorter or
 * tunnel exit wins over an extractor or machine; among equals the one matching `prefer`, else the first from the north
 * going clockwise. A direction that would point into another feeder gives way to `prefer`, else to the first side
 * no feeder stands on. Null when nothing feeds `t`.
 */
export function flowDir(t: Tile, at: Lookup, prefer: Dir): Dir | null {
  let fed = 0;
  let best: Dir | null = null;
  let bestRank = 4;
  for (const side of SIDES) {
    const n = next(t, side);
    const p = at(n.x, n.y);
    const dir = opp(side);
    if (!p || !outputsToward(p, dir)) continue;
    fed |= 1 << side;
    // Kinds 1..5 are the conveyors.
    const rank = (p.kind <= Kind.express ? 0 : 2) + (dir === prefer ? 0 : 1);
    if (rank < bestRank) {
      best = dir;
      bestRank = rank;
    }
  }
  if (best === null || !(fed & (1 << best))) return best;
  if (!(fed & (1 << prefer))) return prefer;
  return SIDES.find((d) => !(fed & (1 << d))) ?? best;
}

/** `SM_TUNNEL_REACH` in core/sim/world.blood: the farthest an exit may stand from its entrance. */
export const TUNNEL_REACH = 5;

/**
 * The way a tunnel at `t` faces to become the exit of an unpaired entrance behind it, as `sm_pair` in
 * core/sim/belts.blood decides: the nearest tunnel facing the same way must be an entrance. The lookup cannot see
 * pairs, so an entrance counts as paired when the next tunnel facing its way beyond `t`, within reach, is an exit.
 */
export function tunnelDir(t: Tile, at: Lookup, prefer: Dir): Dir | null {
  let first: Dir | null = null;
  for (const d of SIDES) {
    let found = false;
    for (let k = 1; k <= TUNNEL_REACH; k++) {
      const p = at(t.x - DX[d] * k, t.y - DY[d] * k);
      if (p?.kind !== Kind.tunnel || p.dir !== d) continue;
      found = p.shape === 0 && !exitAhead(t, d, TUNNEL_REACH - k, at);
      break;
    }
    if (!found) continue;
    if (d === prefer) return d;
    first ??= d;
  }
  return first;
}

/** Is the first tunnel facing `d` within `reach` tiles beyond `t` an exit? */
function exitAhead(t: Tile, d: Dir, reach: number, at: Lookup): boolean {
  for (let j = 1; j <= reach; j++) {
    const p = at(t.x + DX[d] * j, t.y + DY[d] * j);
    if (p?.kind === Kind.tunnel && p.dir === d) return p.shape === 1;
  }
  return false;
}

/** Direction for a building of `kind` placed at `t`: the flow it continues, unless the player turned the tool by hand. */
export function placeDir(kind: Kind, t: Tile, at: Lookup, dir: Dir, manual: boolean): Dir {
  if (manual || !followsFlow(kind)) return dir;
  return flowDir(t, at, dir) ?? (kind === Kind.tunnel ? tunnelDir(t, at, dir) : null) ?? dir;
}

/** Does the extractor at `e`, facing `dir`, already put its output into a building? */
export function feedsSomething(e: Tile, dir: Dir, at: Lookup): boolean {
  const o = next(e, dir);
  const p = at(o.x, o.y);
  return p !== null && takesFrom(p, opp(dir));
}

/** An extractor turned to face the first belt of a line. */
export interface Turn {
  x: number;
  y: number;
  from: Dir;
  to: Dir;
}

interface Source {
  /** From the extractor toward the belt tile. */
  to: Dir;
  /** Faces the tile already, or feeds nothing and can turn to it. */
  usable: boolean;
  turn: Turn | null;
}

/**
 * The extractor beside belt tile `t` that a belt there flows out of: one already facing `t`, else one feeding
 * nothing (which turns to face `t`), else a busy one. `ahead` is a side to leave out: where the belt itself points.
 */
function sourceBeside(t: Tile, at: Lookup, ahead: Dir | null): Source | null {
  let free: Source | null = null;
  let busy: Source | null = null;
  for (const side of SIDES) {
    if (side === ahead) continue;
    const e = next(t, side);
    const p = at(e.x, e.y);
    if (p?.kind !== Kind.extractor) continue;
    const to = opp(side);
    if (p.dir === to) return { to, usable: true, turn: null };
    if (!free && !feedsSomething(e, p.dir, at)) free = { to, usable: true, turn: { x: e.x, y: e.y, from: p.dir, to } };
    busy ??= { to, usable: false, turn: null };
  }
  return free ?? busy;
}

/** Can a line at end tile `t` flow out of an extractor: one on `t`, or a usable one beside it? */
function sourceAt(t: Tile, at: Lookup): boolean {
  return at(t.x, t.y)?.kind === Kind.extractor || sourceBeside(t, at, null)?.usable === true;
}

export interface PathPlan {
  steps: PathStep[];
  turn: Turn | null;
}

/**
 * What a belt drag along `trail` (one tile for a click) builds with a path `kind`. Belts flow out of extractors: a
 * drag laid from open ground (nothing feeds its first tile and no belt stands there) that ends on an extractor, or
 * beside one facing it or feeding nothing, is laid backwards. The extractor the line flows out of turns to face its
 * first belt when it feeds nothing yet. A lone tile keeps a belt of `kind` already there as it is, else continues a
 * flow into it, else points away from an extractor beside it; all three only while the tool has not been turned by
 * hand (`manual`).
 */
export function planPath(kind: Kind, trail: readonly Tile[], at: Lookup, dir: Dir, manual: boolean): PathPlan {
  const first = trail[0];
  if (!first) return { steps: [], turn: null };
  const start = at(first.x, first.y);
  if (trail.length === 1) {
    const one = (d: Dir, turn: Turn | null = null): PathPlan => ({ steps: [{ x: first.x, y: first.y, dir: d }], turn });
    if (manual) return one(dir);
    if (start?.kind === kind) return one(start.dir, sourceBeside(first, at, start.dir)?.turn ?? null);
    const flow = flowDir(first, at, dir);
    if (flow !== null) return one(flow);
    const src = sourceBeside(first, at, null);
    return src ? one(src.to, start === null ? src.turn : null) : one(dir);
  }
  const fromStart = sourceAt(first, at);
  // Kinds 1..5 are the conveyors: a drag from one, or from a tile something feeds, carries that line on.
  const carriesOn = (start !== null && start.kind <= Kind.express) || flowDir(first, at, dir) !== null;
  const reversed = !fromStart && !carriesOn && sourceAt(trail[trail.length - 1]!, at);
  let steps = beltPath(reversed ? trail.slice().reverse() : trail, dir);
  // A drag that starts on the extractor itself lays nothing there.
  if (at(steps[0]!.x, steps[0]!.y)?.kind === Kind.extractor) steps = steps.slice(1);
  const head = steps[0];
  if (!head || (!fromStart && !reversed) || !laysOn(head, kind, at)) return { steps, turn: null };
  return { steps, turn: sourceBeside(head, at, head.dir)?.turn ?? null };
}

/** Will a belt of `kind` stand on `t` after laying: free, or a belt of that kind already? */
function laysOn(t: Tile, kind: Kind, at: Lookup): boolean {
  const p = at(t.x, t.y);
  return p === null || p.kind === kind;
}

export interface Laid {
  /** One undo group: the belts, then the extractor's turn. */
  group: UndoAction[];
  touched: number;
  /** The last placement error, 0 when none. Money running out (-4) stops the line. */
  error: number;
}

/**
 * Lays `plan` with `kind`. Belts of the same kind already there are turned, other buildings are left alone. The
 * extractor turns last, whenever a belt of `kind` now stands where it will point, even one that was there before.
 */
export function layPath(kind: Kind, plan: PathPlan, at: Lookup, command: Command): Laid {
  const group: UndoAction[] = [];
  let error = 0;
  let touched = 0;
  for (const s of plan.steps) {
    const there = at(s.x, s.y);
    if (there) {
      if (there.kind === kind && there.dir !== s.dir && command(Op.rotate, s.x, s.y, s.dir, 0) >= 0) {
        group.push({ t: 'rotate', x: s.x, y: s.y, from: there.dir, to: s.dir });
        touched++;
      }
      continue;
    }
    const r = command(Op.place, kind, s.x, s.y, s.dir);
    if (r >= 0) {
      group.push({ t: 'place', kind, x: s.x, y: s.y, dir: s.dir });
      touched++;
    } else {
      error = r;
      if (r === -4) break;
    }
  }
  const turn = plan.turn;
  if (turn) {
    const b = next(turn, turn.to);
    if (at(b.x, b.y)?.kind === kind && command(Op.rotate, turn.x, turn.y, turn.to, 0) >= 0) {
      group.push({ t: 'rotate', x: turn.x, y: turn.y, from: turn.from, to: turn.to });
    }
  }
  return { group, touched, error };
}
