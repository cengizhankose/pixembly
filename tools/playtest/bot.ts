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
  log(line: string): void;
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
const SHOWPIECES = ['Locomotive', 'Power Loom', 'Steam Engine', 'Garment', 'Electromagnet'];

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
  private readonly built = new Set<string>();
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
        this.hands.log(`charter ${c.n} "${c.title}" at minute ${m.minute}, money ${m.money}, patents ${m.patents}`);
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
    this.built.add(name);
    this.hands.log(`built ${name}: ${parts.length} parts, ${total} coins`);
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
        if (d < 60) spots.push([d, x, y]);
      }
    }
    spots.sort((a, b) => a[0] - b[0]);
    let tried = 0;
    for (const [, x, y] of spots) {
      if (tried >= 60) return;
      if (!this.clear(x - 3, y - 1, w + 4, rows + 2)) continue;
      tried++;
      yield [x, y];
    }
  }

  private clear(x: number, y: number, w: number, h: number): boolean {
    for (let v = y; v < y + h; v++) {
      for (let u = x; u < x + w; u++) if (!this.free(u, v) || (this.map[this.at(u, v)]! & 255) !== 0) return false;
    }
    return true;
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
      parts.push(p);
    };
    plan.parts.forEach(claim);
    // Keep every inlet's mouth open while the others are routed.
    for (const i of plan.inlets) this.used[this.at(i.x, i.y)] = 1;
    for (const inlet of plan.inlets) {
      this.used[this.at(inlet.x, inlet.y)] = 0;
      const route = this.route(inlet);
      if (!route) {
        for (const i of taken) this.used[i] = 0;
        for (const i of plan.inlets) this.used[this.at(i.x, i.y)] = 0;
        return null;
      }
      route.forEach(claim);
    }
    return parts;
  }

  /** Cheapest way from a free deposit to a belt on the inlet tile that heads east, searched backwards. */
  private route(inlet: Inlet): Part[] | null {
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
    if (!this.free(inlet.x, inlet.y)) return null;
    const tunnels = (this.milestones.at(-1)?.charter ?? 1) >= 4;
    const start: Node = {
      x: inlet.x, y: inlet.y, dir: 1, straight: false, next: null, cost: 1,
      parts: [{ kind: Kind.belt, x: inlet.x, y: inlet.y, dir: 1 }],
    };
    const buckets: Node[][] = [];
    const push = (n: Node) => (buckets[n.cost] ??= []).push(n);
    const seen = new Set<number>();
    const onPath = (n: Node | null, x: number, y: number): boolean => {
      for (; n; n = n.next) if (n.parts.some((p) => p.x === x && p.y === y)) return true;
      return false;
    };
    push(start);
    for (let c = 1; c < 160; c++) {
      for (const n of buckets[c] ?? []) {
        const id = (this.at(n.x, n.y) * 4 + n.dir) * 2 + (n.straight ? 1 : 0);
        if (seen.has(id)) continue;
        seen.add(id);
        for (const d of [0, 1, 2, 3] as Dir[]) {
          if (n.straight ? d !== n.dir : d === (n.dir + 2) % 4) continue;
          const x = n.x - DX[d];
          const y = n.y - DY[d];
          if (!this.free(x, y) || onPath(n, x, y)) continue;
          if ((this.map[this.at(x, y)]! & 255) === inlet.raw + 1) {
            const out: Part[] = [{ kind: Kind.extractor, x, y, dir: d }];
            for (let k: Node | null = n; k; k = k.next) out.push(...k.parts);
            return out;
          }
          const ore = (this.map[this.at(x, y)]! & 255) !== 0 ? 3 : 0;
          push({ x, y, dir: d, straight: false, next: n, cost: n.cost + 1 + ore, parts: [{ kind: Kind.belt, x, y, dir: d }] });
          if (!tunnels) continue;
          for (let k = 2; k <= 5; k++) {
            const ex = x - DX[d] * k;
            const ey = y - DY[d] * k;
            if (!this.free(ex, ey) || onPath(n, ex, ey)) continue;
            push({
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

  /** The hall with five trees around it: two on the west side at different rows, fed one after another. */
  private async hall(): Promise<void> {
    const w = Math.max(...SHOWPIECES.map(depthOf)) + 3;
    const rows = SHOWPIECES.reduce((s, n) => s + rowsOf(n) + 1, 0);
    for (const [x, y] of this.sites('Power Loom', w + 6, rows)) {
      // All five join one collecting belt that runs north into the hall's south edge.
      const bus = x + w;
      const plan: Plan = { parts: [{ kind: Kind.hall, x: bus - 1, y: y - 1, dir: 1 }], inlets: [] };
      let row = y + 3;
      const last = row + rows - rowsOf(SHOWPIECES.at(-1)!) - 1;
      for (let v = y + 2; v <= last; v++) plan.parts.push({ kind: Kind.belt, x: bus, y: v, dir: 0 });
      for (const n of SHOWPIECES) {
        tree(n, bus - 1, row, plan);
        row += rowsOf(n) + 1;
      }
      if (!this.clear(x - 3, y - 2, w + 6, rows + 5)) continue;
      const parts = this.connect(plan);
      if (!parts) continue;
      await this.construct('hall', parts);
      return;
    }
    throw new Stuck('No room for the exhibition hall');
  }
}
