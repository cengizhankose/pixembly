/**
 * Plays Pixembly like a tidy human: reads the charter, lays out a production tree next to a depot,
 * connects deposits with belts and tunnels, files patents, and wins the exhibition.
 * It sees and touches the game only through `Hands`, so the same bot runs on the bare Wasm core
 * (fast) and on the real screen with mouse and keyboard.
 */
import type { BuildingInfo, Charter, Contract, Exhibition, Hud, ItemInfo, KindInfo } from '../../web/src/core/core';
import { DX, DY, Kind, MAP_H, MAP_W, NONE, type Dir } from '../../web/src/core/ids';

export interface Hands {
  place(kind: Kind, x: number, y: number, dir: Dir): Promise<number>;
  remove(x: number, y: number): Promise<number>;
  patent(item: number): Promise<number>;
  accept(slot: number): Promise<number>;
  judge(): Promise<number>;
  /** Lets game time pass. */
  wait(ticks: number): Promise<void>;
  map(): Promise<Uint32Array>;
  hud(): Promise<Hud>;
  charter(): Promise<Charter>;
  item(i: number): Promise<ItemInfo>;
  inventions(): Promise<number[]>;
  kinds(): Promise<KindInfo[]>;
  contracts(): Promise<Contract[]>;
  exhibition(): Promise<Exhibition>;
  building(x: number, y: number): Promise<BuildingInfo | null>;
  log(line: string): Promise<void>;
}

const RAW = ['Iron Ore', 'Copper Ore', 'Coal', 'Stone', 'Log', 'Cotton', 'Sand', 'Clay'];
type Recipe = readonly [machine: Kind, a: string, b?: string];
const { furnace: F, press: P, lathe: L, loom: W, assembler: A } = Kind;

/** What the notebook would tell a player who has explored a little. */
const RECIPES: Record<string, Recipe> = {
  'Iron Ingot': [F, 'Iron Ore'],
  'Copper Ingot': [F, 'Copper Ore'],
  Brick: [F, 'Stone'],
  Charcoal: [F, 'Log'],
  Coke: [F, 'Coal'],
  'Steel Ingot': [F, 'Iron Ingot'],
  'Iron Plate': [P, 'Iron Ingot'],
  'Copper Plate': [P, 'Copper Ingot'],
  'Steel Plate': [P, 'Steel Ingot'],
  Plank: [L, 'Log'],
  'Iron Rod': [L, 'Iron Ingot'],
  Screw: [L, 'Iron Rod'],
  'Copper Wire': [L, 'Copper Ingot'],
  Gear: [L, 'Iron Plate'],
  'Steel Pipe': [L, 'Steel Plate'],
  Yarn: [W, 'Cotton'],
  Cloth: [W, 'Yarn'],
  Gearbox: [A, 'Gear', 'Iron Plate'],
  Crankshaft: [A, 'Gear', 'Iron Rod'],
  Crate: [A, 'Plank', 'Screw'],
  Electromagnet: [A, 'Copper Wire', 'Iron Rod'],
  Sail: [A, 'Cloth', 'Plank'],
  Garment: [A, 'Cloth', 'Yarn'],
  Boiler: [A, 'Steel Plate', 'Copper Plate'],
  Piston: [A, 'Steel Pipe', 'Iron Rod'],
  'Spinning Jenny': [A, 'Gear', 'Plank'],
  'Steam Engine': [A, 'Boiler', 'Piston'],
  'Power Loom': [A, 'Steam Engine', 'Spinning Jenny'],
  Locomotive: [A, 'Steam Engine', 'Steel Plate'],
};
/** Built in this order when a charter asks for more patents than its goods bring. */
const EXTRAS = ['Copper Plate', 'Copper Wire', 'Brick', 'Charcoal', 'Coke', 'Crankshaft', 'Electromagnet', 'Garment', 'Sail', 'Spinning Jenny', 'Boiler'];

interface Part {
  kind: Kind;
  x: number;
  y: number;
  dir: Dir;
}
interface Inlet {
  raw: number;
  x: number;
  y: number;
}
interface Plan {
  parts: Part[];
  inlets: Inlet[];
}

const rowsOf = (name: string): number => {
  const r = RECIPES[name];
  if (!r) return 1;
  return rowsOf(r[1]) + (r[2] ? rowsOf(r[2]) : 0);
};
const depthOf = (name: string): number => {
  const r = RECIPES[name];
  return r ? 1 + Math.max(depthOf(r[1]), r[2] ? depthOf(r[2]) : 0) : 0;
};

/**
 * The machine for `name` at (x, y) facing east. Its first input sits directly behind it on the same
 * row; the second is a subtree below that comes up a belt into the machine's south side.
 */
function tree(name: string, x: number, y: number, plan: Plan): void {
  const r = RECIPES[name];
  if (!r) {
    plan.inlets.push({ raw: RAW.indexOf(name), x, y });
    return;
  }
  plan.parts.push({ kind: r[0], x, y, dir: 1 });
  tree(r[1], x - 1, y, plan);
  if (!r[2]) return;
  const below = y + rowsOf(r[1]);
  for (let v = y + 1; v <= below; v++) plan.parts.push({ kind: Kind.belt, x, y: v, dir: 0 });
  tree(r[2], x - 1, below, plan);
}

export class Stuck extends Error {}

export class Bot {
  private map: Uint32Array = new Uint32Array(0);
  private readonly used = new Uint8Array(MAP_W * MAP_H);
  /** Tiles with a tunnel mouth. Tunnels on one line pair with the nearest mouth, so they may not overlap. */
  private readonly mouths = new Set<number>();
  /** Item name -> where its line ends in a depot. */
  private readonly built = new Map<string, { x: number; y: number }>();
  readonly milestones: { charter: number; minute: number; money: number; patents: number }[] = [];

  constructor(private readonly hands: Hands) {}

  private at = (x: number, y: number) => y * MAP_W + x;
  private inside = (x: number, y: number) => x > 0 && y > 0 && x < MAP_W - 1 && y < MAP_H - 1;
  private free = (x: number, y: number) => this.inside(x, y) && !this.used[this.at(x, y)];

  async play(maxMinutes = 240): Promise<void> {
    this.map = await this.hands.map();
    for (;;) {
      const h = await this.hands.hud();
      if (h.won) return;
      if (h.tick > maxMinutes * 1200) throw new Stuck(`Charter ${h.charter} not finished after ${maxMinutes} minutes`);
      const c = await this.hands.charter();
      if (this.milestones.at(-1)?.charter !== c.n) {
        const m = { charter: c.n, minute: Math.round(h.tick / 120) / 10, money: Math.round(h.money), patents: h.patents };
        this.milestones.push(m);
        await this.hands.log(`charter ${c.n} "${c.title}" at minute ${m.minute}, money ${m.money}, patents ${m.patents}`);
      }
      if (c.n >= 8) await this.exhibit();
      else await this.work(c);
      await this.filePatents();
      await this.hands.wait(100);
    }
  }

  private async work(c: Charter): Promise<void> {
    for (const g of c.goals) {
      if (g.have >= g.need || g.item === NONE) continue;
      const name = (await this.hands.item(g.item)).name;
      if (RECIPES[name] && !this.built.has(name)) await this.line(name);
    }
    const h = await this.hands.hud();
    const short = c.goals.find((g) => g.item === NONE && g.have < g.need);
    if (short && h.patentable === 0 && c.goals.every((g) => g === short || g.have >= g.need)) {
      const next = EXTRAS.find((n) => !this.built.has(n));
      if (next) await this.line(next);
    }
    for (const k of await this.hands.contracts()) if (!k.accepted) await this.hands.accept(k.slot);
  }

  private async filePatents(): Promise<void> {
    for (const i of await this.hands.inventions()) {
      const it = await this.hands.item(i);
      if (it.owner || it.raw || it.scrap) continue;
      if ((await this.hands.hud()).money > it.fee) await this.hands.patent(i);
    }
  }

  /** Saves up, then builds; the kinds must be unlocked by now. */
  private async line(name: string): Promise<void> {
    const w = depthOf(name) + 2;
    const rows = rowsOf(name);
    for (const [x, y] of this.sites(name, w, rows)) {
      const plan: Plan = { parts: [{ kind: Kind.depot, x: x + w - 1, y, dir: 1 }], inlets: [] };
      tree(name, x + w - 2, y, plan);
      const parts = this.connect(plan);
      if (!parts) continue;
      await this.construct(name, parts);
      this.built.set(name, { x: x + w - 1, y });
      return;
    }
    throw new Stuck(`No room for a ${name} line`);
  }

  private async construct(name: string, parts: Part[]): Promise<void> {
    const cost = new Map((await this.hands.kinds()).map((k) => [k.kind, k.cost]));
    const total = parts.reduce((s, p) => s + (cost.get(p.kind) ?? 0), 0);
    for (let i = 0; (await this.hands.hud()).money < total; i++) {
      if (i > 3000) throw new Stuck(`Cannot afford a ${name} line (${total})`);
      await this.hands.wait(40);
    }
    for (const p of parts) {
      const r = await this.hands.place(p.kind, p.x, p.y, p.dir);
      if (r < 0) throw new Stuck(`place kind ${p.kind} at ${p.x},${p.y} for ${name}: error ${r}`);
    }
    await this.hands.log(`built ${name}: ${parts.length} parts, ${total} coins`);
  }

  /** Free rectangles, nearest to the deposits the item needs. */
  private *sites(name: string, w: number, rows: number): Generator<[number, number]> {
    const raws = new Set<number>();
    const walk = (n: string): void => {
      const r = RECIPES[n];
      if (!r) raws.add(RAW.indexOf(n));
      else for (const i of r.slice(1) as string[]) walk(i);
    };
    walk(name);
    const near = [...raws].map((r) => this.nearest(r, MAP_W / 2, MAP_H / 2));
    const cx = near.reduce((s, p) => s + p[0], 0) / near.length;
    const cy = near.reduce((s, p) => s + p[1], 0) / near.length;
    const spots: [number, number, number][] = [];
    for (let y = 4; y < MAP_H - rows - 4; y++) {
      for (let x = 8; x < MAP_W - w - 4; x++) {
        const d = Math.abs(x - 4 - cx) + Math.abs(y + rows / 2 - cy);
        if (d < 80) spots.push([d, x, y]);
      }
    }
    spots.sort((a, b) => a[0] - b[0]);
    const tried: [number, number][] = [];
    for (const [, x, y] of spots) {
      if (tried.length >= 80) return;
      if (tried.some(([u, v]) => Math.abs(u - x) + Math.abs(v - y) < 3)) continue;
      if (!this.clear(x - 3, y - 1, w + 4, rows + 2, false)) continue;
      tried.push([x, y]);
      yield [x, y];
    }
  }

  private clear(x: number, y: number, w: number, h: number, onDeposits: boolean): boolean {
    for (let v = y; v < y + h; v++) {
      for (let u = x; u < x + w; u++) if (!this.free(u, v) || (!onDeposits && (this.map[this.at(u, v)]! & 255) !== 0)) return false;
    }
    return true;
  }

  private release(tiles: readonly number[]): void {
    for (const i of tiles) {
      this.used[i] = 0;
      this.mouths.delete(i);
    }
  }

  private nearest(raw: number, x: number, y: number): [number, number] {
    let best: [number, number] = [x, y];
    let score = Infinity;
    for (let i = 0; i < this.map.length; i++) {
      if ((this.map[i]! & 255) !== raw + 1 || this.used[i]) continue;
      const u = i % MAP_W;
      const v = (i / MAP_W) | 0;
      const d = Math.abs(u - x) + Math.abs(v - y);
      if (d < score) [score, best] = [d, [u, v]];
    }
    return best;
  }

  /** Adds extractors and belts for every inlet, or gives the tiles back and returns null. */
  private connect(plan: Plan): Part[] | null {
    const taken: number[] = [];
    const parts: Part[] = [];
    const claim = (p: Part) => {
      const size = p.kind === Kind.hall ? 3 : 1;
      for (let v = 0; v < size; v++) {
        for (let u = 0; u < size; u++) {
          const i = this.at(p.x + u, p.y + v);
          if (this.used[i]) continue;
          this.used[i] = 1;
          taken.push(i);
        }
      }
      if (p.kind === Kind.tunnel) this.mouths.add(this.at(p.x, p.y));
      parts.push(p);
    };
    plan.parts.forEach(claim);
    // Keep every inlet's mouth open while the others are routed.
    for (const i of plan.inlets) this.used[this.at(i.x, i.y)] = 1;
    for (const inlet of plan.inlets) {
      this.used[this.at(inlet.x, inlet.y)] = 0;
      const route = this.route(inlet.x, inlet.y, 1, (x, y, dir) =>
        this.free(x, y) && (this.map[this.at(x, y)]! & 255) === inlet.raw + 1 ? { kind: Kind.extractor, x, y, dir } : null,
      );
      if (!route) {
        this.release(taken);
        for (const i of plan.inlets) this.used[this.at(i.x, i.y)] = 0;
        return null;
      }
      route.forEach(claim);
    }
    return parts;
  }

  /**
   * Cheapest way to a belt on (tx, ty) that heads `into`, searched backwards from there until `source`
   * accepts a tile and says what stands on it.
   */
  private route(tx: number, ty: number, into: Dir, source: (x: number, y: number, dir: Dir) => Part | null, limit = 160): Part[] | null {
    interface Node {
      x: number;
      y: number;
      dir: Dir;
      /** A tunnel entrance takes items only from behind. */
      straight: boolean;
      parts: Part[];
      next: Node | null;
      cost: number;
    }
    if (!this.free(tx, ty)) return null;
    const tunnels = (this.milestones.at(-1)?.charter ?? 1) >= 4;
    const start: Node = {
      x: tx, y: ty, dir: into, straight: false, next: null, cost: 1,
      parts: [{ kind: Kind.belt, x: tx, y: ty, dir: into }],
    };
    const buckets: Node[][] = [];
    const best = new Map<number, number>();
    const idOf = (x: number, y: number, dir: Dir, straight: boolean) => (this.at(x, y) * 4 + dir) * 2 + (straight ? 1 : 0);
    /** Whether a way of this cost is worth following; keeps the queue small. */
    const better = (x: number, y: number, dir: Dir, straight: boolean, cost: number): boolean => {
      const id = idOf(x, y, dir, straight);
      if (cost >= limit || (best.get(id) ?? Infinity) <= cost) return false;
      best.set(id, cost);
      return true;
    };
    const push = (n: Node) => (buckets[n.cost] ??= []).push(n);
    const onPath = (n: Node | null, x: number, y: number): boolean => {
      for (; n; n = n.next) if (n.parts.some((p) => p.x === x && p.y === y)) return true;
      return false;
    };
    best.set(idOf(tx, ty, into, false), 1);
    push(start);
    const clearSpan = (x: number, y: number, d: Dir, k: number, n: Node): boolean => {
      for (let i = 1; i < k; i++) {
        const u = x - DX[d] * i;
        const v = y - DY[d] * i;
        if (this.mouths.has(this.at(u, v)) || onPath(n, u, v)) return false;
      }
      return true;
    };
    for (let c = 1; c < limit; c++) {
      for (const n of buckets[c] ?? []) {
        if (best.get(idOf(n.x, n.y, n.dir, n.straight)) !== c) continue;
        for (const d of [0, 1, 2, 3] as Dir[]) {
          if (n.straight ? d !== n.dir : d === (n.dir + 2) % 4) continue;
          const x = n.x - DX[d];
          const y = n.y - DY[d];
          const first = source(x, y, d);
          if (first && !onPath(n, x, y)) {
            const out: Part[] = [first];
            for (let k: Node | null = n; k; k = k.next) out.push(...k.parts);
            return out;
          }
          if (!this.free(x, y) || onPath(n, x, y)) continue;
          const ore = (this.map[this.at(x, y)]! & 255) !== 0 ? 3 : 0;
          if (better(x, y, d, false, n.cost + 1 + ore)) push({ x, y, dir: d, straight: false, next: n, cost: n.cost + 1 + ore, parts: [{ kind: Kind.belt, x, y, dir: d }] });
          if (!tunnels) continue;
          for (let k = 2; k <= 5; k++) {
            const ex = x - DX[d] * k;
            const ey = y - DY[d] * k;
            const mouth = source(ex, ey, d);
            // A line's last machine pushes east, so a tunnel mouth right at its output must head east too.
            if (mouth?.kind === Kind.belt && d === 1 && clearSpan(x, y, d, k, n)) {
              const out: Part[] = [{ kind: Kind.tunnel, x: ex, y: ey, dir: d }, { kind: Kind.tunnel, x, y, dir: d }];
              for (let m: Node | null = n; m; m = m.next) out.push(...m.parts);
              return out;
            }
            if (!this.free(ex, ey) || onPath(n, ex, ey) || !clearSpan(x, y, d, k, n)) continue;
            if (better(ex, ey, d, true, n.cost + 6 + k)) push({
              x: ex, y: ey, dir: d, straight: true, next: n, cost: n.cost + 6 + k,
              parts: [{ kind: Kind.tunnel, x: ex, y: ey, dir: d }, { kind: Kind.tunnel, x, y, dir: d }],
            });
          }
        }
      }
    }
    return null;
  }

  private async exhibit(): Promise<void> {
    if (!this.built.has('hall')) {
      await this.hall();
      return;
    }
    const e = await this.hands.exhibition();
    if (e.ready && e.score > Math.max(...e.rival_scores)) await this.hands.judge();
  }

  /** Puts the hall between the running lines and belts five of them into it instead of their depots. */
  private async hall(): Promise<void> {
    const own: { value: number; end: { x: number; y: number } }[] = [];
    for (const i of await this.hands.inventions()) {
      const it = await this.hands.item(i);
      const end = this.built.get(it.name);
      // A rival may have been faster on some of them, and the hall takes only your own patents.
      if (end && it.owner === 1) own.push({ value: it.value, end });
    }
    if (own.length < 5) throw new Stuck(`Only ${own.length} running lines with an own patent`);
    const ends = own.sort((a, b) => b.value - a.value).slice(0, 5).map((o) => o.end);
    const cx = ends.reduce((t, e) => t + e.x, 0) / ends.length;
    const cy = ends.reduce((t, e) => t + e.y, 0) / ends.length;
    const spots: [number, number, number][] = [];
    for (let y = 6; y < MAP_H - 9; y++) {
      for (let x = 6; x < MAP_W - 9; x++) {
        if (this.clear(x - 2, y - 2, 7, 7, true)) spots.push([Math.abs(x - cx) + Math.abs(y - cy), x, y]);
      }
    }
    spots.sort((a, b) => a[0] - b[0]);
    const tried: [number, number][] = [];
    for (const [, hx, hy] of spots) {
      if (tried.length >= 40) break;
      if (tried.some(([x, y]) => Math.abs(x - hx) + Math.abs(y - hy) < 5)) continue;
      tried.push([hx, hy]);
      const parts = this.feedHall(hx, hy, ends);
      if (!parts) continue;
      const cost = (await this.hands.kinds()).find((k) => k.kind === Kind.hall)!.cost;
      for (let i = 0; (await this.hands.hud()).money < cost + 1000; i++) {
        if (i > 3000) throw new Stuck('Cannot afford the hall');
        await this.hands.wait(40);
      }
      for (const e of ends) if ((await this.hands.remove(e.x, e.y)) < 0) throw new Stuck(`remove depot at ${e.x},${e.y}`);
      await this.construct('hall', parts);
      this.built.set('hall', { x: hx, y: hy });
      return;
    }
    throw new Stuck('No room for the exhibition hall');
  }

  private feedHall(hx: number, hy: number, ends: readonly { x: number; y: number }[]): Part[] | null {
    const taken: number[] = [];
    const claim = (x: number, y: number) => {
      if (this.used[this.at(x, y)]) return;
      this.used[this.at(x, y)] = 1;
      taken.push(this.at(x, y));
    };
    for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) claim(hx + u, hy + v);
    const doors: [number, number, Dir][] = [];
    for (let k = 0; k < 3; k++) doors.push([hx - 1, hy + k, 1], [hx + k, hy - 1, 2], [hx + 3, hy + k, 3], [hx + k, hy + 3, 0]);
    const parts: Part[] = [{ kind: Kind.hall, x: hx, y: hy, dir: 1 }];
    for (const e of ends) {
      doors.sort((a, b) => Math.abs(a[0] - e.x) + Math.abs(a[1] - e.y) - Math.abs(b[0] - e.x) - Math.abs(b[1] - e.y));
      let found: Part[] | null = null;
      for (const [x, y, dir] of doors.filter((d) => this.free(d[0], d[1])).slice(0, 3)) {
        // The line's last machine pushes east into the old depot tile, so the belt there may not head west.
        const limit = Math.abs(x - e.x) + Math.abs(y - e.y) + 40;
        found = this.route(x, y, dir, (u, v, d) => (u === e.x && v === e.y && d !== 3 ? { kind: Kind.belt, x: u, y: v, dir: d } : null), limit);
        if (found) break;
      }
      if (!found) {
        if (process.env.BOT_DEBUG) console.log(`hall ${hx},${hy}: no way from ${e.x},${e.y}`);
        this.release(taken);
        return null;
      }
      for (const p of found) {
        claim(p.x, p.y);
        if (p.kind === Kind.tunnel) this.mouths.add(this.at(p.x, p.y));
      }
      parts.push(...found);
    }
    return parts;
  }
}
