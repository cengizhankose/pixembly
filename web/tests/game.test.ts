import { stepsTo } from '../src/game/recipes';
import { describe, expect, test } from 'bun:test';
import { Core, type GameEvent } from '../src/core/core';
import { DX, DY, Ev, Kind, MAP_W, Op, type Dir } from '../src/core/ids';
import { beltPath, dragPath, extendTrail, type Tile } from '../src/game/belt';
import { layPath, pieceAt, placeDir, planPath, TUNNEL_REACH, type Lookup, type PathPlan } from '../src/game/flow';
import { hintFacing } from '../src/game/input';
import { duration, perMinute, short } from '../src/game/format';
import { pressSlot, SLOTS } from '../src/game/slots';
import { Tutorial, TUTORIAL } from '../src/game/tutorial';
import { applyUndo, UndoStack, type Command } from '../src/game/undo';

const ev = (type: number, a = 0, b = 0, c = 0): GameEvent => [type, a, b, c, 0, 0];

/** The real module, built by tools/build.sh (PIXEMBLY_WASM overrides the path). */
const wasmPath = process.env.PIXEMBLY_WASM ?? new URL('../public/pixembly.wasm', import.meta.url).pathname;
const module = await WebAssembly.compile(await Bun.file(wasmPath).arrayBuffer());

describe('belt path from a drag', () => {
  test('straight line points every belt the same way', () => {
    const path = dragPath({ x: 2, y: 5 }, { x: 6, y: 5 }, 0);
    expect(path.map((p) => [p.x, p.y, p.dir])).toEqual([
      [2, 5, 1],
      [3, 5, 1],
      [4, 5, 1],
      [5, 5, 1],
      [6, 5, 1],
    ]);
  });

  test('one turn: along the longer axis first, then the corner turns by itself', () => {
    const path = dragPath({ x: 0, y: 0 }, { x: 3, y: 2 }, 0);
    expect(path.map((p) => [p.x, p.y, p.dir])).toEqual([
      [0, 0, 1],
      [1, 0, 1],
      [2, 0, 1],
      [3, 0, 2],
      [3, 1, 2],
      [3, 2, 2],
    ]);
  });

  test('a trail keeps its heading before turning', () => {
    let trail: Tile[] = [{ x: 0, y: 0 }];
    trail = extendTrail(trail, { x: 0, y: 1 });
    trail = extendTrail(trail, { x: 3, y: 2 });
    expect(trail).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ]);
  });

  test('dragging back on itself takes belts off the end', () => {
    let trail: Tile[] = [{ x: 0, y: 0 }];
    trail = extendTrail(trail, { x: 4, y: 0 });
    trail = extendTrail(trail, { x: 2, y: 0 });
    expect(trail).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(beltPath(trail, 0).map((p) => p.dir)).toEqual([1, 1, 1]);
  });

  test('a lone tile uses the tool direction', () => {
    expect(beltPath([{ x: 1, y: 1 }], 3)).toEqual([{ x: 1, y: 1, dir: 3 }]);
  });
});

describe('slot cycling', () => {
  const memory = SLOTS.map((s) => s[0]!);
  const open = new Set<Kind>([Kind.belt, Kind.tunnel, Kind.express, Kind.extractor, Kind.press]);
  const unlocked = (k: Kind) => open.has(k);

  test('a new slot picks its remembered variant', () => {
    expect(pressSlot(0, null, memory, unlocked)).toEqual({ tool: Kind.belt, locked: null });
  });

  test('pressing again cycles and skips locked variants', () => {
    expect(pressSlot(0, Kind.belt, memory, unlocked).tool).toBe(Kind.tunnel);
    expect(pressSlot(0, Kind.tunnel, memory, unlocked).tool).toBe(Kind.express);
    expect(pressSlot(0, Kind.express, memory, unlocked).tool).toBe(Kind.belt);
  });

  test('a slot with one usable variant toggles off', () => {
    expect(pressSlot(3, Kind.press, memory, unlocked)).toEqual({ tool: null, locked: null });
    expect(pressSlot(1, Kind.extractor, memory, unlocked)).toEqual({ tool: null, locked: null });
  });

  test('a locked remembered variant falls back to an unlocked one', () => {
    const m = memory.slice();
    m[0] = Kind.sorter;
    expect(pressSlot(0, null, m, unlocked).tool).toBe(Kind.belt);
  });

  test('an all-locked slot reports the lock and keeps the tool', () => {
    expect(pressSlot(4, Kind.belt, memory, unlocked)).toEqual({ tool: Kind.belt, locked: Kind.loom });
  });
});

describe('number formatting', () => {
  test('short numbers', () => {
    expect(short(0)).toBe('0');
    expect(short(999)).toBe('999');
    expect(short(1000)).toBe('1k');
    expect(short(12400)).toBe('12.4k');
    expect(short(12449)).toBe('12.4k');
    expect(short(1520)).toBe('1.52k');
    expect(short(-1520)).toBe('-1.52k');
    expect(short(999_999)).toBe('1M');
    expect(short(2_500_000_000)).toBe('2.5B');
    expect(short(2.5)).toBe('2.5');
    expect(short(999.6)).toBe('1k');
  });

  test('rates and times', () => {
    expect(perMinute(1240)).toBe('+1.24k/min');
    expect(perMinute(-30)).toBe('-30/min');
    expect(duration(20 * 65)).toBe('1:05');
    expect(duration(20 * 3725)).toBe('1:02:05');
  });
});

describe('undo stack', () => {
  test('undoes the newest group, last action first, as inverses', () => {
    const u = new UndoStack();
    u.push([{ t: 'place', kind: Kind.belt, x: 1, y: 1, dir: 1 }]);
    u.push([
      { t: 'place', kind: Kind.belt, x: 2, y: 1, dir: 1 },
      { t: 'rotate', x: 1, y: 1, from: 1, to: 2 },
    ]);
    expect(u.size).toBe(2);
    expect(u.pop()).toEqual([
      { t: 'rotate', x: 1, y: 1, from: 2, to: 1 },
      { t: 'remove', kind: Kind.belt, x: 2, y: 1, dir: 1, filter: -1 },
    ]);
    expect(u.pop()).toEqual([{ t: 'remove', kind: Kind.belt, x: 1, y: 1, dir: 1, filter: -1 }]);
    expect(u.pop()).toBeNull();
  });

  test('a removal comes back with its sorter filter', () => {
    const u = new UndoStack();
    u.push([{ t: 'remove', kind: Kind.sorter, x: 4, y: 4, dir: 2, filter: 9 }]);
    expect(u.pop()).toEqual([{ t: 'place', kind: Kind.sorter, x: 4, y: 4, dir: 2, filter: 9 }]);
  });

  test('empty groups are ignored and old groups fall off', () => {
    const u = new UndoStack(2);
    u.push([]);
    expect(u.size).toBe(0);
    for (let i = 0; i < 3; i++) u.push([{ t: 'place', kind: Kind.belt, x: i, y: 0, dir: 1 }]);
    expect(u.size).toBe(2);
    u.pop();
    expect(u.pop()).toEqual([{ t: 'remove', kind: Kind.belt, x: 1, y: 0, dir: 1, filter: -1 }]);
  });
});

describe('tutorial', () => {
  test('advances when the player does the thing', () => {
    const t = new Tutorial();
    expect(t.current?.id).toBe('extractor');
    expect(t.current?.slot).toBe(1);
    expect(t.feed(ev(Ev.built, Kind.belt))).toBe(false);
    expect(t.wantsDeposit(Kind.extractor)).toBe('Iron Ore');
    expect(t.wantsDeposit(Kind.belt)).toBeNull();
    expect(t.feed(ev(Ev.built, Kind.extractor), 'Iron Ore')).toBe(true);
    expect(t.current?.id).toBe('belt');
    t.feed(ev(Ev.built, Kind.belt));
    expect(t.current?.id).toBe('belt');
    expect(t.feed(ev(Ev.built, Kind.belt))).toBe(true);
    expect(t.current?.id).toBe('furnace');
  });

  test('the first extractor only counts on iron ore', () => {
    const t = new Tutorial();
    expect(t.feed(ev(Ev.built, Kind.extractor), 'Copper Ore')).toBe(false);
    expect(t.current?.id).toBe('extractor');
    expect(t.feed(ev(Ev.built, Kind.extractor), 'Iron Ore')).toBe(true);
    expect(t.current?.id).toBe('belt');
  });

  test('every step has a touch text without keys or hover', () => {
    for (const s of TUTORIAL) expect(s.touch).not.toMatch(/\b(press [0-9P]|key|hover|click)\b/i);
  });

  test('steps done early are skipped over', () => {
    const t = new Tutorial();
    t.feed(ev(Ev.built, Kind.depot));
    t.feed(ev(Ev.built, Kind.furnace));
    for (let i = 0; i < 3; i++) t.feed(ev(Ev.built, Kind.belt));
    t.feed(ev(Ev.built, Kind.extractor), 'Iron Ore');
    expect(t.current?.id).toBe('ingot');
    t.feed(ev(Ev.invention, 8));
    expect(t.current?.id).toBe('patent');
    expect(t.current?.hint).toBe('patent');
    t.feed(ev(Ev.patented, 8));
    t.feed(ev(Ev.charter, 1));
    expect(t.current?.id).toBe('press');
    expect(t.current?.charter).toBe(2);
  });

  test('charter 2 follows its open goals: no patent step when the patent goal is already met', () => {
    // Charter 1 done with its patent filed.
    const t = new Tutorial({ step: TUTORIAL.findIndex((s) => s.id === 'patent'), counts: {} });
    t.feed(ev(Ev.patented, 8));
    t.feed(ev(Ev.charter, 1));
    // Charter 2: plate 0/10, rod 0/10, patents held 1/1.
    t.goals(2, [false, false, true]);
    expect(t.current?.id).toBe('press');
    t.feed(ev(Ev.built, Kind.press));
    expect(t.current?.id).toBe('lathe');
    t.feed(ev(Ev.built, Kind.lathe));
    expect(t.current?.id).toBe('charter2');
    expect(TUTORIAL.some((s) => s.charter === 2 && /another|one more/i.test(s.title + s.text))).toBe(false);
  });

  test('the patent step shows only while that goal is open, and goals met early pass their steps', () => {
    const t = new Tutorial();
    expect(t.syncCharter(2)).toBe(true);
    // A save loaded mid-charter: plates are delivered, rods and the patent are still owed.
    expect(t.goals(2, [true, false, false])).toBe(true);
    expect(t.current?.id).toBe('lathe');
    t.feed(ev(Ev.built, Kind.lathe));
    expect(t.current?.id).toBe('patent2');
    expect(t.current?.hint).toBe('patent');
    expect(t.goals(2, [true, false, true])).toBe(true);
    expect(t.current?.id).toBe('charter2');
    t.feed(ev(Ev.charter, 2));
    expect(t.done).toBe(true);
    expect(t.current).toBeNull();
  });

  test("goals of another charter do not pass this charter's steps", () => {
    const t = new Tutorial({ step: TUTORIAL.findIndex((s) => s.id === 'press'), counts: {} });
    expect(t.goals(1, [true, true, true])).toBe(false);
    expect(t.current?.id).toBe('press');
  });

  test('state round-trips, skip ends it, and a later charter jumps ahead', () => {
    const a = new Tutorial();
    a.feed(ev(Ev.built, Kind.extractor), 'Iron Ore');
    const b = new Tutorial(a.state());
    expect(b.current?.id).toBe('belt');
    b.skip();
    expect(b.done).toBe(true);
    const c = new Tutorial();
    expect(c.syncCharter(2)).toBe(true);
    expect(c.current?.id).toBe('press');
    expect(c.syncCharter(3)).toBe(true);
    expect(c.done).toBe(true);
  });
});

describe('the way to a goal', () => {
  const NO = 0xffffffff;
  const raw = { a: NO, b: NO, raw: true, made: false };
  // 0 ore, 1 ingot (made), 2 steel, 3 plate, 4 pipe, 5 engine = plate + pipe; both need steel.
  const items = [
    raw,
    { a: 0, b: NO, raw: false, made: true },
    { a: 1, b: NO, raw: false, made: false },
    { a: 2, b: NO, raw: false, made: false },
    { a: 3, b: NO, raw: false, made: false },
    { a: 3, b: 4, raw: false, made: false },
  ];
  test('lists each missing part once, in making order', () => {
    expect(stepsTo(5, (i) => items[i] ?? null)).toEqual([2, 3, 4, 5]);
  });
  test('shows the goal itself even when it was made before', () => {
    expect(stepsTo(1, (i) => items[i] ?? null)).toEqual([1]);
  });
});

describe('placement follows the flow', () => {
  type Spot = [x: number, y: number, kind: Kind, dir: Dir, shape?: number];
  const world = (spots: Spot[]): Lookup => {
    const m = new Map(spots.map(([x, y, kind, dir, shape = 0]) => [`${x},${y}`, { kind, dir, shape }]));
    return (x, y) => m.get(`${x},${y}`) ?? null;
  };
  const DIRS: Dir[] = [0, 1, 2, 3];
  const at0 = { x: 5, y: 5 };
  const dirs = (p: PathPlan) => p.steps.map((s) => [s.x, s.y, s.dir]);

  test('a lone belt and a machine continue a line running any of the four ways', () => {
    for (const d of DIRS) {
      const at = world([[at0.x - DX[d], at0.y - DY[d], Kind.belt, d]]);
      const other = ((d + 1) % 4) as Dir;
      expect(placeDir(Kind.furnace, at0, at, other, false)).toBe(d);
      expect(planPath(Kind.belt, [at0], at, other, false)).toEqual({ steps: [{ ...at0, dir: d }], turn: null });
    }
  });

  test('machines, splitter sides and tunnel exits feed; tunnel entrances and depots do not', () => {
    expect(placeDir(Kind.belt, at0, world([[4, 5, Kind.press, 1]]), 0, false)).toBe(1);
    // A splitter facing north west of the tile puts items out of its right side, eastward.
    expect(placeDir(Kind.belt, at0, world([[4, 5, Kind.splitter, 0]]), 0, false)).toBe(1);
    expect(placeDir(Kind.belt, at0, world([[4, 5, Kind.tunnel, 1, 1]]), 0, false)).toBe(1);
    expect(placeDir(Kind.belt, at0, world([[4, 5, Kind.tunnel, 1, 0]]), 0, false)).toBe(0);
    expect(placeDir(Kind.belt, at0, world([[4, 5, Kind.depot, 1]]), 0, false)).toBe(0);
    // A belt beside the tile that runs past it feeds nothing here.
    expect(placeDir(Kind.furnace, at0, world([[4, 5, Kind.belt, 0]]), 2, false)).toBe(2);
  });

  test('turning the tool by hand wins over the flow', () => {
    const at = world([[4, 5, Kind.belt, 1], [5, 6, Kind.extractor, 1]]);
    expect(placeDir(Kind.furnace, at0, at, 2, true)).toBe(2);
    expect(planPath(Kind.belt, [at0], at, 2, true)).toEqual({ steps: [{ ...at0, dir: 2 }], turn: null });
  });

  test('with two feeding neighbours the tool direction picks, else the first from the north', () => {
    const at = world([[4, 5, Kind.belt, 1], [5, 4, Kind.belt, 2]]);
    expect(placeDir(Kind.belt, at0, at, 1, false)).toBe(1);
    expect(placeDir(Kind.belt, at0, at, 2, false)).toBe(2);
    expect(placeDir(Kind.belt, at0, at, 3, false)).toBe(2);
  });

  test('kinds without an input keep the tool direction', () => {
    const at = world([[4, 5, Kind.belt, 1]]);
    expect(placeDir(Kind.extractor, at0, at, 0, false)).toBe(0);
    expect(placeDir(Kind.depot, at0, at, 0, false)).toBe(0);
  });

  test('a drag toward an extractor from its west side is laid backwards, out of it, and turns it', () => {
    const at = world([[5, 5, Kind.extractor, 1]]);
    const plan = planPath(Kind.belt, extendTrail([{ x: 1, y: 5 }], { x: 4, y: 5 }), at, 1, false);
    expect(dirs(plan)).toEqual([
      [4, 5, 3],
      [3, 5, 3],
      [2, 5, 3],
      [1, 5, 3],
    ]);
    expect(plan.turn).toEqual({ x: 5, y: 5, from: 1, to: 3 });
    // Ending on the extractor itself lays nothing there.
    expect(dirs(planPath(Kind.belt, extendTrail([{ x: 1, y: 5 }], { x: 5, y: 5 }), at, 1, false))[0]).toEqual([4, 5, 3]);
  });

  test('a drag away from an extractor keeps its way, from beside it or from on it', () => {
    const at = world([[5, 5, Kind.extractor, 1]]);
    const beside = planPath(Kind.belt, extendTrail([{ x: 5, y: 6 }], { x: 5, y: 9 }), at, 1, false);
    expect(beside.steps.map((s) => s.dir)).toEqual([2, 2, 2, 2]);
    expect(beside.steps[0]).toEqual({ x: 5, y: 6, dir: 2 });
    expect(beside.turn).toEqual({ x: 5, y: 5, from: 1, to: 2 });
    const on = planPath(Kind.belt, extendTrail([{ x: 5, y: 5 }], { x: 5, y: 8 }), at, 1, false);
    expect(dirs(on)).toEqual([
      [5, 6, 2],
      [5, 7, 2],
      [5, 8, 2],
    ]);
    expect(on.turn).toEqual({ x: 5, y: 5, from: 1, to: 2 });
    // Already facing the line: nothing to turn.
    expect(planPath(Kind.belt, extendTrail([{ x: 6, y: 5 }], { x: 9, y: 5 }), at, 1, false).turn).toBeNull();
  });

  test('a drag between two extractors flows out of the one it starts at', () => {
    const at = world([[0, 5, Kind.extractor, 0], [6, 5, Kind.extractor, 0]]);
    const plan = planPath(Kind.belt, extendTrail([{ x: 1, y: 5 }], { x: 5, y: 5 }), at, 0, false);
    expect(plan.steps.map((s) => [s.x, s.dir])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);
    expect(plan.turn).toEqual({ x: 0, y: 5, from: 0, to: 1 });
  });

  test('a lone belt beside an extractor points away from it', () => {
    const plan = planPath(Kind.belt, [{ x: 5, y: 4 }], world([[5, 5, Kind.extractor, 1]]), 1, false);
    expect(plan).toEqual({ steps: [{ x: 5, y: 4, dir: 0 }], turn: { x: 5, y: 5, from: 1, to: 0 } });
  });

  test('an extractor that already feeds something is never turned', () => {
    const lone = (out: Spot) => planPath(Kind.belt, [{ x: 5, y: 4 }], world([[5, 5, Kind.extractor, 1], out]), 1, false);
    expect(lone([6, 5, Kind.belt, 1])).toEqual({ steps: [{ x: 5, y: 4, dir: 0 }], turn: null });
    expect(lone([6, 5, Kind.furnace, 2]).turn).toBeNull();
    expect(lone([6, 5, Kind.depot, 0]).turn).toBeNull();
    // A belt that runs back into the extractor, a machine whose output faces it or another extractor takes nothing.
    expect(lone([6, 5, Kind.belt, 3]).turn).toEqual({ x: 5, y: 5, from: 1, to: 0 });
    expect(lone([6, 5, Kind.furnace, 3]).turn).not.toBeNull();
    expect(lone([6, 5, Kind.extractor, 1]).turn).not.toBeNull();
    // Nor when something other than a belt stands where the belt would go.
    expect(planPath(Kind.belt, [{ x: 5, y: 4 }], world([[5, 5, Kind.extractor, 1], [5, 4, Kind.depot, 0]]), 1, false).turn).toBeNull();
  });

  test('ordinary drags away from extractors are laid as before', () => {
    const at = world([[20, 20, Kind.extractor, 1]]);
    for (const [a, b] of [
      [{ x: 2, y: 5 }, { x: 6, y: 5 }],
      [{ x: 0, y: 0 }, { x: 3, y: 2 }],
      [{ x: 9, y: 9 }, { x: 4, y: 1 }],
    ] as const) {
      const trail = extendTrail([a], b);
      expect(planPath(Kind.belt, trail, at, 0, false)).toEqual({ steps: beltPath(trail, 0), turn: null });
    }
    expect(planPath(Kind.belt, [{ x: 2, y: 2 }], at, 3, false)).toEqual({ steps: [{ x: 2, y: 2, dir: 3 }], turn: null });
  });

  test('a drag from a machine output to a depot beside an extractor keeps its way and leaves the extractor alone', () => {
    for (const busy of [true, false]) {
      const spots: Spot[] = [[1, 5, Kind.furnace, 1], [7, 5, Kind.depot, 0], [6, 4, Kind.extractor, 0]];
      if (busy) spots.push([6, 3, Kind.belt, 0]);
      const plan = planPath(Kind.belt, extendTrail([{ x: 2, y: 5 }], { x: 6, y: 5 }), world(spots), 0, false);
      expect(dirs(plan)).toEqual([
        [2, 5, 1],
        [3, 5, 1],
        [4, 5, 1],
        [5, 5, 1],
        [6, 5, 1],
      ]);
      expect(plan.turn).toBeNull();
    }
  });

  test('extending a line next to a free extractor carries the line on, from its last belt or the tile it feeds', () => {
    const at = world([[0, 5, Kind.belt, 1], [1, 5, Kind.belt, 1], [4, 4, Kind.extractor, 0]]);
    const fromEnd = planPath(Kind.belt, extendTrail([{ x: 1, y: 5 }], { x: 4, y: 5 }), at, 0, false);
    expect(dirs(fromEnd)).toEqual([
      [1, 5, 1],
      [2, 5, 1],
      [3, 5, 1],
      [4, 5, 1],
    ]);
    expect(fromEnd.turn).toBeNull();
    expect(planPath(Kind.belt, extendTrail([{ x: 2, y: 5 }], { x: 4, y: 5 }), at, 0, false).steps.map((s) => s.dir)).toEqual([1, 1, 1]);
  });

  test('a drag from open ground that ends beside a busy extractor is not reversed', () => {
    const at = world([[5, 5, Kind.extractor, 0], [5, 4, Kind.belt, 0]]);
    const plan = planPath(Kind.belt, extendTrail([{ x: 1, y: 5 }], { x: 4, y: 5 }), at, 0, false);
    expect(plan.steps.map((s) => s.dir)).toEqual([1, 1, 1, 1]);
    expect(plan.turn).toBeNull();
  });

  test('a collector belt carries on north past extractors on one side or both, with the tool facing east', () => {
    const line: Spot = [5, 6, Kind.belt, 0];
    const west: Spot = [4, 5, Kind.extractor, 1];
    const east: Spot = [6, 5, Kind.extractor, 3];
    expect(placeDir(Kind.belt, at0, world([line, west]), 1, false)).toBe(0);
    expect(placeDir(Kind.belt, at0, world([line, west, east]), 1, false)).toBe(0);
    expect(planPath(Kind.belt, [at0], world([line, west, east]), 1, false).steps[0]!.dir).toBe(0);
    // The first tile between two extractors: east and west both point into a feeder, so the first free side.
    expect(placeDir(Kind.belt, at0, world([west, east]), 1, false)).toBe(0);
    expect(placeDir(Kind.belt, at0, world([west, east]), 2, false)).toBe(2);
    // A machine feeding the tile gives way to the belt as well.
    expect(placeDir(Kind.belt, at0, world([line, [6, 5, Kind.furnace, 3]]), 3, false)).toBe(0);
  });

  test('a click on a belt already there leaves it as it is, corner and all, unless turned by hand', () => {
    const at = world([[5, 5, Kind.belt, 0], [4, 5, Kind.belt, 1]]);
    expect(planPath(Kind.belt, [at0], at, 1, false)).toEqual({ steps: [{ ...at0, dir: 0 }], turn: null });
    expect(planPath(Kind.belt, [at0], at, 2, true).steps[0]!.dir).toBe(2);
  });

  test('the tool hint names the ghost under the pointer, and nothing once a finger has lifted', () => {
    const ghosts = [
      { kind: Kind.belt, x: 5, y: 5, dir: 3 as Dir, ok: true },
      { kind: Kind.extractor, x: 6, y: 5, dir: 3 as Dir, ok: true },
    ];
    expect(hintFacing(ghosts, at0, Kind.belt, false)).toBe(3);
    expect(hintFacing(ghosts, at0, Kind.belt, true)).toBeNull();
    expect(hintFacing(ghosts, { x: 6, y: 5 }, Kind.belt, false)).toBeNull();
  });
});

describe('placement on the real core', () => {
  /** A fresh factory, money for building, and the iron-ore tile nearest the centre. */
  function factory() {
    const core = Core.create(module, 1234);
    core.command(Op.grant, 100_000);
    const map = core.map();
    let best: { x: number; y: number; d: number } | null = null;
    for (let y = 100; y < 156; y++) {
      for (let x = 100; x < 156; x++) {
        if ((map[y * MAP_W + x]! & 0xff) !== 1) continue;
        const d = (x - 128) ** 2 + (y - 128) ** 2;
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    if (!best) throw new Error('no iron ore near the centre');
    const at: Lookup = (x, y) => pieceAt(core, x, y);
    const command: Command = (op, a, b, c, d) => core.command(op, a, b, c, d);
    return { core, at, command, x: best.x, y: best.y };
  }

  test('a belt dragged toward an east-facing extractor from the west runs out of it; one undo puts both back', () => {
    const { core, at, command, x, y } = factory();
    expect(core.command(Op.place, Kind.extractor, x, y, 1)).toBeGreaterThan(0);
    const plan = planPath(Kind.belt, extendTrail([{ x: x - 4, y }], { x: x - 1, y }), at, 1, false);
    const laid = layPath(Kind.belt, plan, at, command);
    expect(laid.touched).toBe(4);
    for (let i = 1; i <= 4; i++) expect(core.buildingAt(x - i, y)?.dir).toBe(3);
    expect(core.buildingAt(x, y)?.dir).toBe(3);

    const undo = new UndoStack();
    undo.push(laid.group);
    applyUndo(undo.pop()!, command);
    expect(core.buildingAt(x, y)).toMatchObject({ kind: Kind.extractor, dir: 1 });
    for (let i = 1; i <= 4; i++) expect(core.buildingAt(x - i, y)).toBeNull();
  });

  test('a lone belt north of a busy extractor points away and leaves it alone', () => {
    const { core, at, command, x, y } = factory();
    core.command(Op.place, Kind.extractor, x, y, 1);
    core.command(Op.place, Kind.belt, x + 1, y, 1);
    const plan = planPath(Kind.belt, [{ x, y: y - 1 }], at, 1, false);
    expect(plan).toEqual({ steps: [{ x, y: y - 1, dir: 0 }], turn: null });
    layPath(Kind.belt, plan, at, command);
    expect(core.buildingAt(x, y)?.dir).toBe(1);
    expect(core.buildingAt(x, y - 1)?.dir).toBe(0);
  });

  test('a furnace at the end of a westward belt faces west', () => {
    const { core, at, x, y } = factory();
    core.command(Op.place, Kind.belt, x - 1, y - 3, 3);
    expect(placeDir(Kind.furnace, { x: x - 2, y: y - 3 }, at, 1, false)).toBe(3);
    expect(placeDir(Kind.furnace, { x: x - 2, y: y - 3 }, at, 1, true)).toBe(1);
  });

  test('a click on a belt beside a free extractor turns only the extractor: one undo step, no error', () => {
    const { core, at, command, x, y } = factory();
    core.command(Op.place, Kind.extractor, x, y, 1);
    core.command(Op.place, Kind.belt, x, y - 1, 0);
    const plan = planPath(Kind.belt, [{ x, y: y - 1 }], at, 1, false);
    expect(plan.turn).toEqual({ x, y, from: 1, to: 0 });
    const laid = layPath(Kind.belt, plan, at, command);
    expect(laid).toEqual({ group: [{ t: 'rotate', x, y, from: 1, to: 0 }], touched: 0, error: 0 });
    expect(core.buildingAt(x, y)?.dir).toBe(0);
    const undo = new UndoStack();
    undo.push(laid.group);
    expect(undo.size).toBe(1);
    applyUndo(undo.pop()!, command);
    expect(core.buildingAt(x, y)?.dir).toBe(1);
    expect(core.buildingAt(x, y - 1)).toMatchObject({ kind: Kind.belt, dir: 0 });
  });

  /**
   * The same factory with every building kind open: the economy's unlock mask (`Economy.write` in
   * core/economy/save.blood: 36 bytes after its magic) patched in a save, and the FNV-1a checksum redone.
   */
  function unlockAll(core: Core): Core {
    const b = core.save();
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eco = 0;
    while (v.getUint32(eco, true) !== 0x4345_5850) eco++;
    v.setUint32(eco + 36, 0x1_fffe, true);
    let h = 0xcbf2_9ce4_8422_2325n;
    for (let i = 0; i < b.length - 8; i++) h = ((h ^ BigInt(b[i]!)) * 0x100_0000_01b3n) & 0xffff_ffff_ffff_ffffn;
    v.setBigUint64(b.length - 8, h, true);
    return Core.load(module, b);
  }

  test('a tunnel faces on from an unpaired entrance within reach and becomes its exit', () => {
    const f = factory();
    const { x, y } = f;
    const core = unlockAll(f.core);
    const at: Lookup = (tx, ty) => pieceAt(core, tx, ty);
    expect(core.hud().unlocked & (1 << Kind.tunnel)).toBeTruthy();
    const span = TUNNEL_REACH + 2;
    let ty = y - 3;
    while ([...Array(span).keys()].some((i) => core.check(Kind.tunnel, x + i, ty, 1) !== 0)) if (--ty < y - 30) throw new Error('no free row for tunnels');
    core.command(Op.place, Kind.tunnel, x, ty, 1);
    expect(pieceAt(core, x, ty)).toEqual({ kind: Kind.tunnel, dir: 1, shape: 0 });
    expect(placeDir(Kind.tunnel, { x: x + 3, y: ty }, at, 0, false)).toBe(1);
    expect(placeDir(Kind.tunnel, { x: x + TUNNEL_REACH, y: ty }, at, 0, false)).toBe(1);
    expect(placeDir(Kind.tunnel, { x: x + TUNNEL_REACH + 1, y: ty }, at, 0, false)).toBe(0);
    expect(placeDir(Kind.tunnel, { x: x + 3, y: ty }, at, 0, true)).toBe(0);
    core.command(Op.place, Kind.tunnel, x + 3, ty, 1);
    expect(pieceAt(core, x + 3, ty)).toEqual({ kind: Kind.tunnel, dir: 1, shape: 1 });
    // The exit feeds the tile after it; its entrance is paired now, so a tunnel in between follows nothing.
    expect(placeDir(Kind.belt, { x: x + 4, y: ty }, at, 0, false)).toBe(1);
    expect(placeDir(Kind.tunnel, { x: x + 2, y: ty }, at, 0, false)).toBe(0);
  });
});
