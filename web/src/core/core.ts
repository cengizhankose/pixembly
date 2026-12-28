import { MAP_H, MAP_W, Query, type Dir, type Kind, type Op } from './ids';

/** The host half of `core/sim/abi.blood`. Nothing else in `web/` touches Wasm memory. */

export interface Hud {
  money: number;
  tick: number;
  inventions: number;
  patents: number;
  /** 1..8, or 9 in endless mode. */
  charter: number;
  charterProgress: number;
  incomePerMinute: number;
  royaltiesPerMinute: number;
  stock: number;
  unlocked: number;
  patentable: number;
  won: boolean;
  buildings: number;
  moving: number;
}

export interface ItemInfo {
  i: number;
  /** 64-bit identity as hex, equal for every player. */
  key: string;
  name: string;
  shape: number;
  colors: [number, number, number];
  tier: number;
  value: number;
  price: number;
  demand: number;
  raw: boolean;
  scrap: boolean;
  /** Written by hand; false for items the invention engine made up. */
  curated: boolean;
  machine: number;
  a: number;
  b: number;
  /** 0 nobody, 1 you, 2..4 rivals. */
  owner: number;
  /** True once one of your machines has made it. */
  made: boolean;
  stock: number;
  /** Depot arrivals are stored (up to 200) instead of sold. */
  keep: boolean;
  fee: number;
  license: number;
}

export interface BuildingInfo {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  dir: Dir;
  status: number;
  progress: number;
  recipe: { out: number; a: number; b: number } | null;
  buffer: { item: number; n: number }[];
  out: number[];
  filter: number;
  boosted: boolean;
  fuel: number;
  /** Assembler and vat: holds one kind and needs a different second one. */
  waiting?: true;
}

export interface KindInfo {
  kind: Kind;
  name: string;
  cost: number;
  unlocked: boolean;
  /** Item consumed from the warehouse on placement, or NONE. */
  needs_item: number;
  /** Machines from trades, placed free of charge. */
  crated: number;
}
export interface WarehouseRow {
  item: number;
  n: number;
  keep: boolean;
}
export interface Charter {
  n: number;
  title: string;
  text: string;
  goals: { label: string; item: number; have: number; need: number }[];
  unlocks: Kind[];
  /** Coins paid on completion. */
  bonus: number;
}
export interface Contract {
  slot: number;
  customer: string;
  item: number;
  need: number;
  have: number;
  pay: number;
  accepted: boolean;
  /** Ticks left on an offer, -1 once accepted (no deadline). */
  expires: number;
}
export interface Rival {
  id: number;
  name: string;
  firm: string;
  color: number;
  patents: number;
  score: number;
  /** Item the firm works on, or NONE. */
  target: number;
  /** Percent, 0..100. */
  progress: number;
}
export interface Exhibition {
  exhibits: number[];
  score: number;
  rival_scores: number[];
  /** Jury points per exhibit, in the order of `exhibits`. */
  points?: number[];
  ready: boolean;
  won: boolean;
  /** Ticks until the jury can be called again after a loss. */
  retry_in: number;
}
export interface Stats {
  played_ticks: number;
  earned: number;
  royalties: number;
  delivered: number;
  best_item: number;
  /** Income per minute, oldest first. */
  series: number[];
}

interface QueryResult {
  [Query.building]: BuildingInfo | null;
  [Query.kinds]: KindInfo[];
  [Query.item]: ItemInfo;
  [Query.warehouse]: WarehouseRow[];
  [Query.inventions]: number[];
  [Query.charter]: Charter;
  [Query.contracts]: Contract[];
  [Query.rivals]: Rival[];
  [Query.exhibition]: Exhibition;
  [Query.stats]: Stats;
}

export type GameEvent = [type: number, a: number, b: number, c: number, d: number, e: number];

interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?(): void;
  blood_alloc(bytes: number, align: number): number;
  blood_free(ptr: number, bytes: number): void;
  px_new(seed: number): bigint;
  px_drop(h: bigint): number;
  px_step(h: bigint, ticks: number): number;
  px_command(h: bigint, op: number, a: number, b: number, c: number, d: number): number;
  px_check(h: bigint, kind: number, x: number, y: number, dir: number): number;
  px_map(h: bigint, p: number, n: number): number;
  px_buildings(h: bigint, x0: number, y0: number, x1: number, y1: number, p: number, n: number): number;
  px_items(h: bigint, x0: number, y0: number, x1: number, y1: number, alpha: number, p: number, n: number): number;
  px_hud(h: bigint, p: number, n: number): number;
  px_events(h: bigint, p: number, n: number): number;
  px_query(h: bigint, what: number, arg: number): number;
  px_query_read(h: bigint, p: number, n: number): number;
  px_save(h: bigint): number;
  px_save_read(h: bigint, p: number, n: number): number;
  px_load(p: number, n: number): bigint;
}

export const STRIDE = 8;
const EVENT_STRIDE = 6;
const HUD_FIELDS = 14;
const MAX_EVENTS = 512;

interface Buffer {
  p: number;
  bytes: number;
}

/** The engine file did not arrive; `status` 401 on the public site means the player has not joined. */
export class LoadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let modulePromise: Promise<WebAssembly.Module> | undefined;

export function compileCore(url = 'pixembly.wasm'): Promise<WebAssembly.Module> {
  if (!modulePromise) {
    const p = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new LoadError(`Could not load ${url} (${res.status})`, res.status);
      return WebAssembly.compile(await res.arrayBuffer());
    })();
    modulePromise = p;
    // A failed load is forgotten, so the next call asks again.
    p.catch(() => {
      if (modulePromise === p) modulePromise = undefined;
    });
  }
  return modulePromise;
}

export class Core {
  private readonly e: Exports;
  private readonly h: bigint;
  private readonly buffers = new Map<string, Buffer>();
  private readonly decoder = new TextDecoder();

  private constructor(module: WebAssembly.Module, open: (core: Core) => bigint) {
    this.e = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
    this.e.__wasm_call_ctors?.();
    this.h = open(this);
    if (this.h === 0n) throw new Error('This save file is damaged or from another version');
  }

  static create(module: WebAssembly.Module, seed: number): Core {
    return new Core(module, (c) => c.e.px_new(seed >>> 0));
  }

  static load(module: WebAssembly.Module, bytes: Uint8Array): Core {
    return new Core(module, (c) => {
      const b = c.buffer('load', bytes.length);
      new Uint8Array(c.e.memory.buffer, b.p, bytes.length).set(bytes);
      return c.e.px_load(b.p, bytes.length);
    });
  }

  /** A reusable buffer in Wasm memory. Views must be made after the call that fills it: memory may grow. */
  private buffer(name: string, bytes: number): Buffer {
    const old = this.buffers.get(name);
    if (old && old.bytes >= bytes) return old;
    if (old) this.e.blood_free(old.p, old.bytes);
    const size = Math.max(16, bytes);
    const p = this.e.blood_alloc(size, 16) >>> 0;
    if (!p) throw new Error('Out of memory');
    const made = { p, bytes: size };
    this.buffers.set(name, made);
    return made;
  }

  step(ticks: number): number {
    return this.e.px_step(this.h, ticks) >>> 0;
  }

  /** `>= 0` on success, otherwise a key of `ERRORS`. */
  command(op: Op, a = 0, b = 0, c = 0, d = 0): number {
    return this.e.px_command(this.h, op, a, b, c, d);
  }

  check(kind: Kind, x: number, y: number, dir: Dir): number {
    return this.e.px_check(this.h, kind, x, y, dir);
  }

  map(): Uint32Array {
    const n = MAP_W * MAP_H;
    const b = this.buffer('map', n * 4);
    this.e.px_map(this.h, b.p, n);
    return new Uint32Array(this.e.memory.buffer, b.p, n).slice();
  }

  /** Valid until the next call into the core. */
  buildings(x0: number, y0: number, x1: number, y1: number): Float32Array {
    const n = Math.max(1, (x1 - x0 + 4) * (y1 - y0 + 4)) * STRIDE;
    const b = this.buffer('buildings', n * 4);
    const count = this.e.px_buildings(this.h, x0, y0, x1, y1, b.p, n) >>> 0;
    return new Float32Array(this.e.memory.buffer, b.p, count * STRIDE);
  }

  /** Valid until the next call into the core. */
  items(x0: number, y0: number, x1: number, y1: number, alpha: number): Float32Array {
    const n = Math.max(1, (x1 - x0 + 4) * (y1 - y0 + 4)) * STRIDE;
    const b = this.buffer('items', n * 4);
    const count = this.e.px_items(this.h, x0, y0, x1, y1, alpha, b.p, n) >>> 0;
    return new Float32Array(this.e.memory.buffer, b.p, count * STRIDE);
  }

  hud(): Hud {
    const b = this.buffer('hud', HUD_FIELDS * 8);
    this.e.px_hud(this.h, b.p, HUD_FIELDS);
    const f = new Float64Array(this.e.memory.buffer, b.p, HUD_FIELDS);
    return {
      money: f[0]!,
      tick: f[1]!,
      inventions: f[2]!,
      patents: f[3]!,
      charter: f[4]!,
      charterProgress: f[5]!,
      incomePerMinute: f[6]!,
      royaltiesPerMinute: f[7]!,
      stock: f[8]!,
      unlocked: f[9]!,
      patentable: f[10]!,
      won: f[11] === 1,
      buildings: f[12]!,
      moving: f[13]!,
    };
  }

  events(): GameEvent[] {
    const n = MAX_EVENTS * EVENT_STRIDE;
    const b = this.buffer('events', n * 4);
    const count = this.e.px_events(this.h, b.p, n) >>> 0;
    const view = new Int32Array(this.e.memory.buffer, b.p, count * EVENT_STRIDE);
    const out: GameEvent[] = [];
    for (let i = 0; i < view.length; i += EVENT_STRIDE) {
      out.push([view[i]!, view[i + 1]!, view[i + 2]!, view[i + 3]!, view[i + 4]!, view[i + 5]!]);
    }
    return out;
  }

  query<Q extends Query>(what: Q, arg = 0): QueryResult[Q] {
    const n = this.e.px_query(this.h, what, arg) >>> 0;
    const b = this.buffer('query', n);
    this.e.px_query_read(this.h, b.p, n);
    return JSON.parse(this.decoder.decode(new Uint8Array(this.e.memory.buffer, b.p, n))) as QueryResult[Q];
  }

  buildingAt(x: number, y: number): BuildingInfo | null {
    return this.query(Query.building, y * MAP_W + x);
  }

  save(): Uint8Array {
    const n = this.e.px_save(this.h) >>> 0;
    const b = this.buffer('save', n);
    this.e.px_save_read(this.h, b.p, n);
    return new Uint8Array(this.e.memory.buffer, b.p, n).slice();
  }

  drop(): void {
    this.e.px_drop(this.h);
  }
}
