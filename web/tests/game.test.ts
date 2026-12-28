import { stepsTo } from '../src/game/recipes';
import { describe, expect, test } from 'bun:test';
import type { GameEvent } from '../src/core/core';
import { Ev, Kind } from '../src/core/ids';
import { beltPath, dragPath, extendTrail, type Tile } from '../src/game/belt';
import { duration, perMinute, short } from '../src/game/format';
import { pressSlot, SLOTS } from '../src/game/slots';
import { Tutorial, TUTORIAL } from '../src/game/tutorial';
import { UndoStack } from '../src/game/undo';

const ev = (type: number, a = 0, b = 0, c = 0): GameEvent => [type, a, b, c, 0, 0];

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
