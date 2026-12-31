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
 * The way a building at `t` continues the flow of a neighbour that puts items into `t`. With several, the one
 * matching `prefer` wins, else the first from the north going clockwise. Null when nothing feeds `t`.
 */
export function flowDir(t: Tile, at: Lookup, prefer: Dir): Dir | null {
  let first: Dir | null = null;
  for (const side of SIDES) {
    const n = next(t, side);
    const p = at(n.x, n.y);
    const dir = opp(side);
    if (!p || !outputsToward(p, dir)) continue;
    if (dir === prefer) return dir;
    first ??= dir;
  }
  return first;
}

/** Direction for a building of `kind` placed at `t`: the flow it continues, unless the player turned the tool by hand. */
export function placeDir(kind: Kind, t: Tile, at: Lookup, dir: Dir, manual: boolean): Dir {
  if (manual || !followsFlow(kind)) return dir;
  return flowDir(t, at, dir) ?? dir;
}

/** Does the extractor at `e`, facing `dir`, already put its output into a building? */
export function feedsSomething(e: Tile, dir: Dir, at: Lookup): boolean {
  const o = next(e, dir);
  const p = at(o.x, o.y);
  return p !== null && takesFrom(p, opp(dir));
}

function nearExtractor(t: Tile, at: Lookup): boolean {
  if (at(t.x, t.y)?.kind === Kind.extractor) return true;
  return SIDES.some((side) => {
    const n = next(t, side);
    return at(n.x, n.y)?.kind === Kind.extractor;
  });
}

/** An extractor turned to face the first belt of a line. */
export interface Turn {
  x: number;
  y: number;
  from: Dir;
  to: Dir;
}

interface Source {
  x: number;
  y: number;
  /** From the extractor toward the belt tile. */
  to: Dir;
  turn: Turn | null;
}

/**
 * The extractor beside belt tile `t` that a belt there flows out of: one already facing `t`, else one feeding
 * nothing (which turns to face `t`), else any. `ahead` is a side to leave out: where the belt itself points.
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
    if (p.dir === to) return { x: e.x, y: e.y, to, turn: null };
    if (!free && !feedsSomething(e, p.dir, at)) free = { x: e.x, y: e.y, to, turn: { x: e.x, y: e.y, from: p.dir, to } };
    busy ??= { x: e.x, y: e.y, to, turn: null };
  }
  return free ?? busy;
}

export interface PathPlan {
  steps: PathStep[];
  turn: Turn | null;
}

/**
 * What a belt drag along `trail` (one tile for a click) builds with a path `kind`. Belts flow out of extractors: a
 * drag that does not start on or beside one but ends there is laid backwards. The extractor the line flows out of
 * turns to face its first belt when it feeds nothing yet. A lone tile continues a flow into it, else points away
 * from an extractor beside it; both only while the tool has not been turned by hand (`manual`).
 */
export function planPath(kind: Kind, trail: readonly Tile[], at: Lookup, dir: Dir, manual: boolean): PathPlan {
  const first = trail[0];
  if (!first) return { steps: [], turn: null };
  if (trail.length === 1) {
    const one = (d: Dir, turn: Turn | null = null): PathPlan => ({ steps: [{ x: first.x, y: first.y, dir: d }], turn });
    if (manual) return one(dir);
    const flow = flowDir(first, at, dir);
    if (flow !== null) return one(flow);
    const src = sourceBeside(first, at, null);
    return src ? one(src.to, laysOn(first, kind, at) ? src.turn : null) : one(dir);
  }
  const fromStart = nearExtractor(first, at);
  const reversed = !fromStart && nearExtractor(trail[trail.length - 1]!, at);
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
 * extractor turns last, and only when a belt of `kind` now stands where it will point.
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
  if (turn && touched > 0) {
    const b = next(turn, turn.to);
    if (at(b.x, b.y)?.kind === kind && command(Op.rotate, turn.x, turn.y, turn.to, 0) >= 0) {
      group.push({ t: 'rotate', x: turn.x, y: turn.y, from: turn.from, to: turn.to });
    }
  }
  return { group, touched, error };
}
