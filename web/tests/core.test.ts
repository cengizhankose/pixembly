import { describe, expect, test } from 'bun:test';
import { Core } from '../src/core/core';
import { Ev, Kind, MAP_W, Op, Query, type Dir } from '../src/core/ids';

/** The real module, built by tools/build.sh (PIXEMBLY_WASM overrides the path). */
const wasmPath = process.env.PIXEMBLY_WASM ?? new URL('../public/pixembly.wasm', import.meta.url).pathname;
const module = await WebAssembly.compile(await Bun.file(wasmPath).arrayBuffer());

const IRON_ORE = 0;
const E: Dir = 1;

/** First iron-ore tile nearest the centre with three free tiles east of it. */
function ironSpot(core: Core): { x: number; y: number } {
  const map = core.map();
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = 100; y < 156; y++) {
    for (let x = 100; x < 156; x++) {
      if ((map[y * MAP_W + x]! & 0xff) !== IRON_ORE + 1) continue;
      const d = (x - 128) ** 2 + (y - 128) ** 2;
      if (!best || d < best.d) best = { x, y, d };
    }
  }
  if (!best) throw new Error('no iron ore near the centre');
  return best;
}

describe('core through web/src/core', () => {
  test('first line: extractor, belt, furnace, depot; invention, patent, save, load, continue', () => {
    const core = Core.create(module, 1234);
    const { x, y } = ironSpot(core);
    expect(core.check(Kind.extractor, x, y, E)).toBe(0);
    expect(core.command(Op.place, Kind.extractor, x, y, E)).toBeGreaterThan(0);
    expect(core.command(Op.place, Kind.belt, x + 1, y, E)).toBeGreaterThan(0);
    expect(core.command(Op.place, Kind.belt, x + 2, y, E)).toBeGreaterThan(0);
    expect(core.command(Op.place, Kind.furnace, x + 3, y, E)).toBeGreaterThan(0);
    expect(core.command(Op.place, Kind.depot, x + 4, y, E)).toBeGreaterThan(0);
    expect(core.hud().buildings).toBe(5);
    expect(core.buildingAt(x + 3, y)?.kind).toBe(Kind.furnace);

    let ingot = -1;
    for (let t = 0; t < 2000 && ingot < 0; t++) {
      core.step(1);
      for (const ev of core.events()) if (ev[0] === Ev.invention) ingot = ev[1];
      if (t === 60) {
        const items = core.items(x - 2, y - 2, x + 6, y + 2, 0.5);
        expect(items.length).toBeGreaterThan(0);
      }
    }
    expect(ingot).toBeGreaterThanOrEqual(0);
    expect(core.query(Query.item, ingot).name).toBe('Iron Ingot');

    core.command(Op.grant, 100_000);
    expect(core.command(Op.patent, ingot)).toBeGreaterThanOrEqual(0);
    expect(core.query(Query.item, ingot).owner).toBe(1);

    core.step(200);
    const bytes = core.save();
    expect(bytes.length).toBeGreaterThan(24);
    const again = Core.load(module, bytes);
    expect(again.hud().tick).toBe(core.hud().tick);
    core.step(500);
    again.step(500);
    expect(Array.from(again.save())).toEqual(Array.from(core.save()));
    expect(again.hud().buildings).toBe(5);
    again.drop();
    core.drop();
  });

  test('random and damaged bytes do not load', () => {
    const core = Core.create(module, 7);
    core.step(10);
    const good = core.save();
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    for (let i = 0; i < 50; i++) {
      const junk = new Uint8Array(Math.floor(rnd() * 3000));
      for (let j = 0; j < junk.length; j++) junk[j] = Math.floor(rnd() * 256);
      expect(() => Core.load(module, junk)).toThrow();
      const bad = good.slice();
      bad[Math.floor(rnd() * bad.length)]! ^= 1 + Math.floor(rnd() * 255);
      expect(() => Core.load(module, bad)).toThrow();
      expect(() => Core.load(module, good.slice(0, Math.floor(rnd() * good.length)))).toThrow();
    }
    expect(Core.load(module, good).hud().tick).toBe(10);
    core.drop();
  });

  test('timing: 20,000 belts and 2,000 machines', () => {
    const core = Core.create(module, 4242);
    core.command(Op.grant, 2_000_000_000);
    const map = core.map();
    const free = (x: number, y: number) => core.query(Query.building, y * MAP_W + x) === null;
    let belts = 0;
    let machines = 0;
    // Chains: extractor on a deposit, 20 belts, furnace, depot.
    for (let y = 1; y < 255 && machines < 2000; y++) {
      for (let x = 1; x + 23 < 255 && machines < 2000; x++) {
        if ((map[y * MAP_W + x]! & 0xff) === 0) continue;
        let ok = true;
        for (let i = 0; i < 23 && ok; i++) ok = free(x + i, y);
        if (!ok) continue;
        if (core.command(Op.place, Kind.extractor, x, y, E) <= 0) continue;
        for (let i = 1; i <= 20; i++) if (core.command(Op.place, Kind.belt, x + i, y, E) > 0) belts++;
        if (core.command(Op.place, Kind.furnace, x + 21, y, E) > 0) machines++;
        core.command(Op.place, Kind.depot, x + 22, y, E);
        machines++;
        x += 23;
      }
    }
    // Top up with belt loops (two rows, joined at both ends) wherever the map is still free.
    for (let y = 1; y + 1 < 255 && belts < 20_000; y += 2) {
      for (let x = 1; x + 12 < 255 && belts < 20_000; x++) {
        let ok = true;
        for (let i = 0; i < 12 && ok; i++) ok = free(x + i, y) && free(x + i, y + 1);
        if (!ok) continue;
        for (let i = 0; i < 11; i++) core.command(Op.place, Kind.belt, x + i, y, E);
        core.command(Op.place, Kind.belt, x + 11, y, 2);
        for (let i = 1; i < 12; i++) core.command(Op.place, Kind.belt, x + i, y + 1, 3);
        core.command(Op.place, Kind.belt, x, y + 1, 0);
        belts += 24;
        x += 12;
      }
    }
    for (let y = 1; y < 255 && machines < 2000; y++) {
      for (let x = 1; x < 255 && machines < 2000; x++) {
        if (free(x, y) && core.command(Op.place, Kind.furnace, x, y, E) > 0) machines++;
      }
    }
    core.step(600);
    const hud = core.hud();
    const ticks = 400;
    const t0 = performance.now();
    for (let i = 0; i < ticks; i++) core.step(1);
    const ms = (performance.now() - t0) / ticks;
    const saved = core.save().length;
    console.log(
      `timing: ${belts} belts, ${machines} machines, ${hud.buildings} buildings, ${hud.moving} items moving: ${ms.toFixed(3)} ms per tick; save ${(saved / 1024).toFixed(0)} KiB`,
    );
    expect(belts).toBeGreaterThanOrEqual(20_000);
    expect(machines).toBeGreaterThanOrEqual(2000);
    expect(hud.moving).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(4);
    expect(saved).toBeLessThan(1 << 20);
    core.drop();
  });
});
