import { Kind } from '../core/ids';
import {
  ARROW,
  BLUE,
  BRICK,
  FLAME,
  GLASS,
  LAMP,
  METAL,
  NAVY,
  ORANGE,
  OUTLINE,
  SMOKE,
  WOOD,
  darken,
  itemRoles,
  lighten,
  mix,
} from './palette';
import { Pixels } from './pixels';
import { ICON_OUT, SHAPES, roleIndex, shapeOf } from './shapes';

/**
 * Every sprite of the game, painted in code. World art is 16 texels per tile ("hi"); below about
 * 20 px per tile the renderer switches to the 8-texel "lo" set, which is simplified on purpose.
 * Directional floor pieces (belts, splitter, sorter, tunnel) are painted facing north and rotated by
 * the renderer; machines stay upright and get a rotated output arrow.
 */

export const TILE = 16;
export const LO = 8;
export const BELT_FRAMES = 8;
/** Frames 0..3 loop while working, frame 4 is the idle pose. */
export const MACHINE_FRAMES = 5;
export const IDLE_FRAME = 4;
export const HALL_TILES = 3;

export interface Body {
  main: number;
  light: number;
  dark: number;
}

const TEAL: Body = { main: 0x2aa59a, light: 0x6ae0d0, dark: 0x17665e };
const ROYAL: Body = { main: 0x3a6ac0, light: 0x6a9ae0, dark: 0x223f7a };
const COPPER: Body = { main: 0xc07a3a, light: 0xe8a060, dark: 0x7a4420 };
const IRON: Body = { main: 0x4a5464, light: 0x6e7a8c, dark: 0x2e3440 };
const GREEN: Body = { main: 0x3d7a4a, light: 0x62a868, dark: 0x24502e };
const BRASS = 0xe0b040;
const LIQUID: Body = { main: 0x9a4ad0, light: 0xd8a0ff, dark: 0x5e2a8a };
const CREAM = 0xe8e2d0;
const PANEL = 0x161926;
const PANEL_SHADOW = 0x0f111a;
const VOID = 0x07080c;

/** Housing colours per kind, also used for the zoomed-out look. */
export const BODY: Readonly<Record<number, Body>> = {
  [Kind.belt]: METAL,
  [Kind.splitter]: METAL,
  [Kind.tunnel]: METAL,
  [Kind.sorter]: BLUE,
  [Kind.express]: BLUE,
  [Kind.extractor]: ORANGE,
  [Kind.furnace]: BRICK,
  [Kind.press]: METAL,
  [Kind.lathe]: BLUE,
  [Kind.loom]: TEAL,
  [Kind.assembler]: ROYAL,
  [Kind.vat]: COPPER,
  [Kind.depot]: WOOD,
  [Kind.drive]: IRON,
  [Kind.rail]: GREEN,
  [Kind.hall]: { main: GLASS.main, light: GLASS.light, dark: GLASS.dark },
};

export const isFloor = (kind: number): boolean =>
  kind === Kind.belt || kind === Kind.express || kind === Kind.splitter || kind === Kind.sorter || kind === Kind.tunnel;

/** Kinds whose output side matters, so they get a direction arrow. */
export const hasOutput = (kind: number): boolean => kind >= Kind.extractor && kind <= Kind.vat;

/** Kinds that show a status light. */
export const hasLamp = (kind: number): boolean => kind >= Kind.extractor && kind !== Kind.depot;

const LAMP_HALL = [42, 19] as const;
const LAMP_LOW = [11, 4] as const;
const LAMP_TOP = [11, 1] as const;

/** Where the status light sits (top-left texel of the 4x4 lamp), in hi texels from the building's corner. */
export const lampAt = (kind: number): readonly [number, number] =>
  kind === Kind.hall ? LAMP_HALL : kind === Kind.furnace || kind === Kind.drive ? LAMP_LOW : LAMP_TOP;

/** Where smoke leaves a chimney, in tiles from the building's corner. */
export const CHIMNEY = { x: 4.5 / TILE, y: 0.5 / TILE } as const;

// ── Drawing helpers ──────────────────────────────────────────────────────

function line(p: Pixels, x0: number, y0: number, x1: number, y1: number, c: number): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    p.set(x0, y0, c);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function disc(p: Pixels, cx: number, cy: number, r: number, c: number): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) p.set(x, y, c);
    }
  }
}

/** Riveted metal box like the plated logo letters: outline, bevel, four rivets, optional inset panel. */
function housing(p: Pixels, x: number, y: number, w: number, h: number, body: Body, panel = true): void {
  p.rect(x, y, w, h, OUTLINE);
  p.rect(x + 1, y + 1, w - 2, h - 2, body.main);
  p.rect(x + 1, y + 1, w - 2, 1, body.light);
  p.rect(x + 1, y + 1, 1, h - 2, body.light);
  p.rect(x + 1, y + h - 2, w - 2, 1, body.dark);
  p.rect(x + w - 2, y + 1, 1, h - 2, body.dark);
  p.set(x + 1, y + 1, lighten(body.light, 0.35));
  if (panel) {
    p.rect(x + 3, y + 3, w - 6, h - 6, PANEL);
    p.rect(x + 3, y + 3, w - 6, 1, PANEL_SHADOW);
    p.rect(x + 3, y + 3, 1, h - 6, PANEL_SHADOW);
  }
  for (const [rx, ry] of [
    [x + 2, y + 2],
    [x + w - 3, y + 2],
    [x + 2, y + h - 3],
    [x + w - 3, y + h - 3],
  ] as const) {
    p.set(rx, ry, lighten(body.light, 0.55));
  }
}

/** A short chimney stack in the top-left corner; the body below starts at row 3. */
function chimney(p: Pixels, metal: Body): void {
  p.rect(2, 0, 5, 4, OUTLINE);
  p.rect(3, 0, 3, 4, metal.main);
  p.rect(3, 0, 1, 4, metal.light);
  p.rect(5, 0, 1, 4, metal.dark);
  p.rect(2, 0, 5, 1, OUTLINE);
  p.rect(3, 1, 3, 1, lighten(metal.light, 0.3));
}

// ── Belts ────────────────────────────────────────────────────────────────

interface BeltLook {
  rail: number;
  railLight: number;
  stud: number;
  tread: number;
  treadAlt: number;
  chevron: number;
}

const BELT_LOOK: BeltLook = {
  rail: METAL.dark,
  railLight: METAL.main,
  stud: 0xc9d3dd,
  tread: 0x2a2d3a,
  treadAlt: 0x353949,
  chevron: 0x4d5368,
};
const EXPRESS_LOOK: BeltLook = {
  rail: BLUE.dark,
  railLight: BLUE.main,
  stud: 0x9fe0ff,
  tread: 0x232a3e,
  treadAlt: 0x2c3550,
  chevron: ORANGE.main,
};

/** One texel of a straight north-facing belt: `x` across, `y` along (0 = exit side). */
function beltTexel(look: BeltLook, size: number, x: number, y: number, offset: number): number {
  const last = size - 1;
  if (x === 0 || x === last) return OUTLINE;
  if (size === LO) {
    if (x === 1 || x === last - 1) return (y + offset) % 4 === 1 ? look.stud : look.railLight;
    const phase = (y + offset) % 4;
    if ((phase === 0 && (x === 3 || x === 4)) || (phase === 1 && (x === 2 || x === 5))) return look.chevron;
    return look.tread;
  }
  if (x === 1 || x === last - 1) return look.rail;
  if (x === 2 || x === last - 2) return (y + offset) % 4 === 1 ? look.stud : look.railLight;
  const phase = (y + offset) % 8;
  if ((phase === 0 && (x === 7 || x === 8)) || (phase === 1 && (x === 6 || x === 9)) || (phase === 2 && (x === 5 || x === 10)))
    return look.chevron;
  return (y + offset) % 4 === 0 ? look.treadAlt : look.tread;
}

/**
 * A belt facing north. `shape` 1 enters from the left (west) and 2 from the right (east): the
 * straight belt is bent around the tile corner between entry and exit (radius = across, angle =
 * along), so the rails meet the neighbouring straight belts exactly.
 */
export function paintBelt(express: boolean, shape: number, frame: number, size: number): Pixels {
  const look = express ? EXPRESS_LOOK : BELT_LOOK;
  const offset = size === LO ? frame >> 1 : frame;
  const p = new Pixels(size, size);
  const clampT = (v: number): number => Math.max(0, Math.min(size - 1, Math.floor(v)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (shape === 0) {
        p.set(x, y, beltTexel(look, size, x, y, offset));
        continue;
      }
      const px = (shape === 1 ? x : size - 1 - x) + 0.5;
      const py = y + 0.5;
      const r = Math.hypot(px, py);
      if (r >= size) continue;
      const along = (Math.atan2(py, px) / (Math.PI / 2)) * size;
      const across = shape === 1 ? clampT(r) : size - 1 - clampT(r);
      p.set(x, y, beltTexel(look, size, across, clampT(along), offset));
    }
  }
  return p;
}

/** Splitter: a cross-shaped hub on a belt, riveted corner blocks, orange arrows on its three exits. */
export function paintSplitter(frame: number, size: number): Pixels {
  const p = paintBelt(false, 0, frame, size);
  const s = size / TILE;
  const block = (bx: number, by: number): void => {
    const w = Math.round(4 * s);
    housing(p, bx, by, w, w, METAL, false);
    if (size === LO) p.rect(bx, by, w, w, METAL.dark);
  };
  const w = Math.round(4 * s);
  block(0, 0);
  block(size - w, 0);
  block(0, size - w);
  block(size - w, size - w);
  if (size === LO) {
    p.rect(3, 3, 2, 2, ORANGE.main);
    return p;
  }
  // Side exits: the hub also feeds left and right, so their rails are open across the middle.
  p.rect(0, 4, 3, 8, 0x2a2d3a);
  p.rect(13, 4, 3, 8, 0x2a2d3a);
  p.rect(0, 4, 3, 1, METAL.main);
  p.rect(13, 4, 3, 1, METAL.main);
  p.rect(0, 11, 3, 1, METAL.dark);
  p.rect(13, 11, 3, 1, METAL.dark);
  p.grid(['..y..', '.yyy.', 'yyyyy'], { y: ORANGE.light }, 6, 1);
  p.grid(['..y', '.yy', 'yyy', '.yy', '..y'], { y: ORANGE.light }, 0, 6, false);
  p.grid(['y..', 'yy.', 'yyy', 'yy.', 'y..'], { y: ORANGE.light }, 13, 6, false);
  p.grid(['.oo.', 'oyyo', 'oyyo', '.oo.'], { y: ORANGE.main }, 6, 6, false);
  return p;
}

/** Sorter: a belt between two blue filter gates with grilles, arrow on the front. */
export function paintSorter(frame: number, size: number): Pixels {
  const p = paintBelt(false, 0, frame, size);
  if (size === LO) {
    p.rect(0, 2, 2, 4, BLUE.main);
    p.rect(6, 2, 2, 4, BLUE.main);
    p.rect(3, 3, 2, 2, BLUE.light);
    return p;
  }
  for (const gx of [0, 12]) {
    housing(p, gx, 3, 4, 10, BLUE, false);
    for (let y = 5; y <= 10; y += 2) p.rect(gx + 1, y, 2, 1, BLUE.dark);
  }
  p.grid(['.y.', 'yyy'], { y: ORANGE.light }, 6, 1);
  p.grid(['o.o.o', '.o.o.', 'o.o.o'], { o: BLUE.light }, 6, 7, false);
  return p;
}

/** Tunnel mouth overlay, drawn above items so they vanish into it. Entrance: hood north, mouth faces the belt. */
export function paintPortal(exit: boolean, size: number): Pixels {
  const p = new Pixels(size, size);
  const half = size / 2;
  const top = exit ? half - 1 : 0;
  const h = half + 1;
  if (size === LO) {
    p.rect(0, top, size, h, OUTLINE);
    p.rect(1, top + (exit ? 1 : 0), size - 2, h - 1, METAL.dark);
    p.rect(2, exit ? top : top + h - 3, size - 4, 2, VOID);
    return p;
  }
  housing(p, 0, top, size, h, METAL, false);
  const mouthY = exit ? top + 1 : top + h - 4;
  p.rect(3, mouthY, 10, 3, VOID);
  p.rect(2, exit ? mouthY + 3 : mouthY - 1, 12, 1, METAL.shine);
  p.rect(3, exit ? mouthY : mouthY + 2, 10, 1, darken(METAL.deep, 0.4));
  p.rect(6, exit ? top + h - 4 : top + 2, 4, 2, ORANGE.main);
  p.rect(6, exit ? top + h - 4 : top + 2, 4, 1, ORANGE.light);
  return p;
}

// ── Machines ─────────────────────────────────────────────────────────────

const working = (frame: number): boolean => frame !== IDLE_FRAME;

function paintExtractor(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, ORANGE);
  const bob = [0, 1, 2, 1, 0][f]!;
  p.rect(4, 4, 8, 1, METAL.shine);
  p.rect(4, 5, 8, 1, METAL.dark);
  line(p, 5, 6, 4, 12, METAL.main);
  line(p, 10, 6, 11, 12, METAL.dark);
  p.rect(7, 6, 2, 1 + bob, METAL.light);
  const y0 = 7 + bob;
  for (let i = 0; i < 4; i++) {
    const stripe = (i + f) % 2 === 0 ? ORANGE.light : METAL.dark;
    if (i < 2) p.rect(6, y0 + i, 4, 1, stripe);
    else p.rect(7, y0 + i, 2, 1, stripe);
  }
  if (working(f) && bob === 2) {
    p.set(5, 12, ORANGE.light);
    p.set(10, 12, ORANGE.light);
  }
}

function paintFurnace(p: Pixels, f: number): void {
  chimney(p, METAL);
  housing(p, 0, 3, TILE, 13, BRICK, false);
  for (let y = 5; y <= 13; y++) {
    for (let x = 2; x <= 13; x++) {
      const row = Math.floor((y - 5) / 3);
      if ((y - 5) % 3 === 2 || (x + row * 2) % 5 === 0) p.set(x, y, BRICK.dark);
    }
  }
  p.rect(4, 7, 8, 7, OUTLINE);
  p.rect(5, 6, 6, 1, OUTLINE);
  p.rect(5, 8, 6, 5, 0x2a0e08);
  p.rect(6, 7, 4, 1, 0x2a0e08);
  const heights: readonly (readonly number[])[] = [
    [2, 4, 5, 3, 4, 2],
    [3, 5, 4, 5, 3, 2],
    [2, 3, 5, 4, 5, 3],
    [3, 4, 3, 5, 4, 3],
    [1, 1, 2, 1, 1, 1],
  ];
  const hs = heights[f]!;
  for (let i = 0; i < 6; i++) {
    const h = hs[i]!;
    for (let k = 0; k < h; k++) {
      const y = 12 - k;
      const c = k >= h - 1 ? FLAME.edge : k >= h - 3 ? FLAME.mid : FLAME.core;
      p.set(5 + i, y, working(f) ? c : k === 0 ? FLAME.edge : 0x6a2a1a);
    }
  }
  p.rect(5, 13, 6, 1, METAL.dark);
  for (let x = 5; x <= 10; x += 2) p.set(x, 13, OUTLINE);
}

function paintPress(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, METAL);
  const s = [0, 1, 3, 1, 0][f]!;
  p.rect(4, 4, 1, 8, METAL.light);
  p.rect(11, 4, 1, 8, METAL.dark);
  p.rect(4, 4, 8, 1, METAL.shine);
  p.rect(7, 5, 2, 1 + s, METAL.main);
  p.rect(5, 6 + s, 6, 2, ORANGE.main);
  p.rect(5, 6 + s, 6, 1, ORANGE.light);
  p.rect(5, 11, 6, 2, METAL.shadow);
  p.rect(5, 11, 6, 1, METAL.light);
  if (s === 3) {
    p.set(4, 10, FLAME.core);
    p.set(11, 10, FLAME.core);
  }
}

function paintLathe(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, BLUE);
  p.rect(4, 5, 3, 6, METAL.main);
  p.rect(4, 5, 1, 6, METAL.light);
  p.rect(4, 11, 8, 1, METAL.shadow);
  p.rect(4, 7, 3, 3, METAL.light);
  p.set(5, 8, ORANGE.main);
  const spoke = [
    [4, 8, 6, 8],
    [4, 7, 6, 9],
    [5, 7, 5, 9],
    [6, 7, 4, 9],
    [4, 8, 6, 8],
  ][f]!;
  p.set(spoke[0]!, spoke[1]!, METAL.shadow);
  p.set(spoke[2]!, spoke[3]!, METAL.shadow);
  for (let x = 7; x <= 10; x++) {
    const odd = (x + f) % 2 === 0;
    p.set(x, 7, odd ? ORANGE.light : ORANGE.main);
    p.set(x, 8, odd ? ORANGE.main : ORANGE.dark);
  }
  p.rect(11, 6, 1, 5, METAL.dark);
  p.set(11, 6, METAL.light);
  if (working(f) && f % 2 === 1) p.set(9, 9, FLAME.core);
}

function paintLoom(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, TEAL);
  for (let x = 4; x <= 11; x += 2) p.rect(x, 4, 1, 5, CREAM);
  p.rect(4, 9, 8, 1, WOOD.light);
  for (let y = 10; y <= 12; y++) for (let x = 4; x <= 11; x++) p.set(x, y, (x + y) % 2 === 0 ? ORANGE.light : ORANGE.main);
  const sx = [4, 6, 9, 6, 4][f]!;
  p.rect(sx, 7, 3, 1, WOOD.light);
  p.rect(sx, 6, 3, 1, WOOD.main);
  p.set(sx + 1, 6, WOOD.dark);
}

function paintAssembler(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, ROYAL);
  p.rect(4, 11, 2, 1, BLUE.light);
  p.rect(10, 11, 2, 1, ORANGE.light);
  p.rect(7, 11, 3, 2, METAL.dark);
  p.rect(7, 11, 3, 1, METAL.main);
  const pose = [
    [6, 6, 4, 9],
    [7, 5, 7, 8],
    [10, 6, 11, 9],
    [9, 5, 9, 8],
    [7, 5, 7, 8],
  ][f]!;
  const [ex, ey, cx, cy] = [pose[0]!, pose[1]!, pose[2]!, pose[3]!];
  line(p, 8, 10, ex, ey, METAL.light);
  line(p, ex, ey, cx, cy, METAL.light);
  p.set(8, 10, ORANGE.main);
  p.set(ex, ey, ORANGE.light);
  p.set(cx - 1, cy, METAL.shine);
  p.set(cx + 1, cy, METAL.shine);
  p.set(cx - 1, cy + 1, METAL.main);
  p.set(cx + 1, cy + 1, METAL.main);
  if (f === 1 || f === 2) p.set(cx, cy + 1, f === 1 ? BLUE.light : ORANGE.light);
}

/** A dye vat seen from above: steel rim, bubbling liquid, a stirring paddle that turns. */
function paintVat(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, COPPER);
  disc(p, 8, 8, 4.9, OUTLINE);
  disc(p, 8, 8, 4.4, METAL.light);
  disc(p, 8.4, 8.4, 4.1, METAL.dark);
  disc(p, 8, 8, 3.4, LIQUID.main);
  disc(p, 8.6, 8.6, 2.6, LIQUID.dark);
  disc(p, 7.8, 7.8, 2.4, LIQUID.main);
  p.set(6, 6, LIQUID.light);
  p.set(7, 5, LIQUID.light);
  p.set(4, 8, METAL.shine);
  p.set(11, 8, METAL.shadow);
  const a = (working(f) ? f : 0) * (Math.PI / 4);
  const dx = Math.round(Math.cos(a) * 2.6);
  const dy = Math.round(Math.sin(a) * 2.6);
  line(p, 8 - dx, 8 - dy, 8 + dx, 8 + dy, WOOD.light);
  p.set(8, 8, WOOD.dark);
  if (!working(f)) return;
  const bubbles = [
    [6, 9, 10, 7],
    [6, 7, 9, 10],
    [7, 10, 10, 6],
    [10, 9, 6, 6],
  ][f]!;
  p.set(bubbles[0]!, bubbles[1]!, LIQUID.light);
  p.set(bubbles[2]!, bubbles[3]!, 0xffffff);
}

function paintDepot(p: Pixels): void {
  housing(p, 0, 0, TILE, TILE, WOOD);
  const x = METAL.light;
  p.rect(4, 4, 8, 1, x);
  p.rect(4, 11, 8, 1, x);
  p.rect(4, 4, 1, 8, x);
  p.rect(11, 4, 1, 8, x);
  line(p, 5, 5, 10, 10, x);
  line(p, 10, 5, 5, 10, x);
  p.rect(7, 7, 2, 2, ORANGE.main);
}

function paintDrive(p: Pixels, f: number): void {
  chimney(p, { main: BRASS, light: lighten(BRASS, 0.4), dark: darken(BRASS, 0.4) });
  housing(p, 0, 3, TILE, 13, IRON);
  p.rect(4, 8, 3, 3, METAL.dark);
  p.rect(4, 8, 3, 1, METAL.main);
  const angle = (working(f) ? f : 0) * (Math.PI / 4);
  disc(p, 9.5, 9.5, 3.2, METAL.light);
  disc(p, 9.5, 9.5, 2.3, PANEL);
  for (const a of [angle, angle + Math.PI / 2]) {
    line(p, Math.round(9 + Math.cos(a) * 2), Math.round(9 + Math.sin(a) * 2), Math.round(9 - Math.cos(a) * 2), Math.round(9 - Math.sin(a) * 2), METAL.main);
  }
  p.set(9, 9, BRASS);
  const pin = [Math.round(9 + Math.cos(angle) * 2), Math.round(9 + Math.sin(angle) * 2)] as const;
  line(p, 6, 9, pin[0], pin[1], BRASS);
  p.rect(3, 4, 10, 1, BRASS);
}

function paintRail(p: Pixels, f: number): void {
  housing(p, 0, 0, TILE, TILE, GREEN);
  for (let x = 3; x <= 12; x += 2) p.set(x, 12, WOOD.dark);
  p.rect(3, 11, 10, 1, METAL.light);
  const x0 = 4 + [0, 1, 2, 1, 0][f]!;
  p.rect(x0, 6, 6, 4, ORANGE.dark);
  p.rect(x0, 6, 6, 1, ORANGE.main);
  p.rect(x0 + 1, 7, 4, 1, ORANGE.deep);
  p.rect(x0 + 1, 5, 4, 1, METAL.main);
  p.rect(x0 + 2, 4, 2, 1, METAL.light);
  p.set(x0 + 1, 10, OUTLINE);
  p.set(x0 + 4, 10, OUTLINE);
}

/** The Exhibition Hall: a 3x3 glass Crystal Palace with a vaulted transept, iron ribs and flags. */
function paintHall(f: number): Pixels {
  const S = TILE * HALL_TILES;
  const p = new Pixels(S, S);
  const glint = (x: number, y: number): boolean => working(f) && (((x - Math.floor(y / 2) - f * 12) % 48) + 48) % 48 < 2;
  const glass = (x: number, y: number, dark: boolean): number => {
    if (glint(x, y)) return GLASS.light;
    const top = y % 5 === 1;
    if ((x + y) % 7 === 0) return lighten(GLASS.main, 0.35);
    return dark ? (top ? GLASS.main : GLASS.dark) : top ? GLASS.light : GLASS.main;
  };
  // Wings.
  for (let y = 21; y <= 40; y++) {
    for (let x = 1; x <= 46; x++) {
      const frame = x % 4 === 0 || y % 5 === 0;
      const side = x <= 6 || x >= 41;
      p.set(x, y, frame ? (side ? METAL.light : GLASS.frame) : glass(x, y, side || y > 33));
    }
  }
  p.rect(1, 20, 46, 2, GLASS.frame);
  p.rect(1, 21, 46, 1, METAL.light);
  // Vaulted transept.
  for (let y = 5; y <= 21; y++) {
    for (let x = 7; x <= 40; x++) {
      const dx = x + 0.5 - 24;
      const dy = y + 0.5 - 22;
      const r = Math.hypot(dx, dy);
      if (r > 17 || dy > 0) continue;
      const a = Math.atan2(-dy, dx);
      const rib = Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.42 && r > 4;
      if (r > 15.8) p.set(x, y, GLASS.frame);
      else if (Math.abs(r - 10) < 0.6 || rib) p.set(x, y, r > 10 ? GLASS.frame : METAL.light);
      else p.set(x, y, glass(x, y, r < 6));
    }
  }
  // Flags.
  p.rect(23, 0, 2, 6, METAL.shine);
  p.set(24, 0, ARROW);
  const wave = f % 2 === 0 || !working(f);
  p.grid(wave ? ['oooooo', 'bbbbbo', 'oooo..'] : ['ooooo.', 'bbbbbo', 'ooooo.'], { o: ORANGE.main, b: BLUE.light }, 25, 1, false);
  for (const fx of [4, 42]) {
    p.rect(fx, 14, 1, 6, METAL.shine);
    p.grid(wave ? ['ooo', 'oo.'] : ['oo.', 'ooo'], { o: fx < 24 ? BLUE.main : ORANGE.main }, fx + 1, 14, false);
  }
  // Doorway.
  for (let y = 29; y <= 40; y++) {
    for (let x = 18; x <= 29; x++) {
      const r = Math.hypot(x + 0.5 - 24, y + 0.5 - 34);
      if (y < 34 && r > 6) continue;
      const rim = y < 34 ? r > 4.9 : x === 18 || x === 29;
      p.set(x, y, rim ? ARROW : y >= 34 || r <= 4.9 ? 0x14161f : ARROW);
    }
  }
  p.rect(23, 34, 2, 7, 0x22263a);
  // Plinth and steps.
  const stone = { main: 0xb8ae96, light: 0xd8d0ba, dark: 0x7a705c };
  p.rect(1, 41, 46, 5, stone.main);
  p.rect(1, 41, 46, 1, stone.light);
  p.rect(1, 45, 46, 1, stone.dark);
  for (let x = 4; x < 46; x += 6) p.set(x, 43, stone.dark);
  p.rect(17, 42, 14, 4, stone.light);
  p.rect(17, 43, 14, 1, stone.main);
  p.rect(17, 45, 14, 1, stone.dark);
  p.outline();
  return p;
}

/** A 16x16 machine sprite (48x48 for the hall). `frame` in 0..MACHINE_FRAMES-1. */
export function paintMachine(kind: number, frame: number): Pixels {
  if (kind === Kind.hall) return paintHall(frame);
  const p = new Pixels(TILE, TILE);
  switch (kind) {
    case Kind.extractor:
      paintExtractor(p, frame);
      break;
    case Kind.furnace:
      paintFurnace(p, frame);
      break;
    case Kind.press:
      paintPress(p, frame);
      break;
    case Kind.lathe:
      paintLathe(p, frame);
      break;
    case Kind.loom:
      paintLoom(p, frame);
      break;
    case Kind.assembler:
      paintAssembler(p, frame);
      break;
    case Kind.vat:
      paintVat(p, frame);
      break;
    case Kind.depot:
      paintDepot(p);
      break;
    case Kind.drive:
      paintDrive(p, frame);
      break;
    case Kind.rail:
      paintRail(p, frame);
      break;
    default:
      housing(p, 0, 0, TILE, TILE, METAL);
  }
  return p;
}

const LO_GLYPH: Readonly<Record<number, readonly string[]>> = {
  [Kind.extractor]: ['####', '.##.', '.##.', '..#.'],
  [Kind.furnace]: ['.#..', '.##.', '####', '####'],
  [Kind.press]: ['####', '.##.', '.##.', '####'],
  [Kind.lathe]: ['.##.', '####', '####', '.##.'],
  [Kind.loom]: ['#.#.', '#.#.', '####', '####'],
  [Kind.assembler]: ['##..', '.#..', '.##.', '..#.'],
  [Kind.vat]: ['#..#', '####', '####', '####'],
  [Kind.depot]: ['#..#', '.##.', '.##.', '#..#'],
  [Kind.drive]: ['.##.', '#..#', '#..#', '.##.'],
  [Kind.rail]: ['.##.', '####', '####', '#..#'],
};
const LO_ACCENT: Readonly<Record<number, number>> = {
  [Kind.extractor]: METAL.shine,
  [Kind.furnace]: FLAME.mid,
  [Kind.press]: ORANGE.light,
  [Kind.lathe]: METAL.shine,
  [Kind.loom]: CREAM,
  [Kind.assembler]: ORANGE.light,
  [Kind.vat]: LIQUID.light,
  [Kind.depot]: METAL.shine,
  [Kind.drive]: BRASS,
  [Kind.rail]: ORANGE.light,
};

/** The zoomed-out machine: a coloured block with a 4x4 glyph, 8x8 (24x24 for the hall). */
export function paintMachineLo(kind: number): Pixels {
  if (kind === Kind.hall) {
    const S = LO * HALL_TILES;
    const p = new Pixels(S, S);
    for (let y = 7; y < 21; y++) for (let x = 1; x < S - 1; x++) p.set(x, y, x % 3 === 0 || y % 3 === 0 ? GLASS.frame : GLASS.main);
    disc(p, 12, 11, 8, GLASS.frame);
    disc(p, 12, 11, 7, GLASS.light);
    for (let y = 11; y < 21; y++) for (let x = 1; x < S - 1; x++) p.set(x, y, x % 3 === 0 || y % 3 === 0 ? GLASS.frame : y > 16 ? GLASS.dark : GLASS.main);
    p.rect(10, 15, 4, 6, ARROW);
    p.rect(11, 16, 2, 5, 0x14161f);
    p.rect(1, 21, S - 2, 2, 0xb8ae96);
    p.outline();
    return p;
  }
  const body = BODY[kind] ?? METAL;
  const p = new Pixels(LO, LO);
  p.rect(0, 0, LO, LO, OUTLINE);
  p.rect(1, 1, 6, 6, body.main);
  p.rect(1, 1, 6, 1, body.light);
  p.rect(1, 1, 1, 6, body.light);
  p.rect(1, 6, 6, 1, body.dark);
  p.rect(6, 1, 1, 6, body.dark);
  p.grid(LO_GLYPH[kind] ?? ['####', '####', '####', '####'], { '#': LO_ACCENT[kind] ?? METAL.shine }, 2, 2, false);
  return p;
}

// ── Small pieces ─────────────────────────────────────────────────────────

/** Output arrow pointing north, inside the top edge of the tile. */
export function paintArrow(size: number): Pixels {
  const p = new Pixels(size, size);
  if (size === LO) p.grid(['.yy.', 'yyyy'], { y: ARROW }, 2, 1);
  else p.grid(['..yy..', '.yyyy.', 'yyyyyy'], { y: ARROW, h: lighten(ARROW, 0.5) }, 5, 1);
  if (size !== LO) p.set(7, 1, lighten(ARROW, 0.6));
  return p;
}

export const LAMP_COLORS = [LAMP.idle, LAMP.working, LAMP.blocked, LAMP.fuel] as const;

export function paintLamp(color: number): Pixels {
  const p = new Pixels(4, 4);
  p.grid(['.oo.', 'ohco', 'ocdo', '.oo.'], { h: lighten(color, 0.6), c: color, d: darken(color, 0.25) }, 0, 0, false);
  return p;
}

/** One corner bracket of a frame (top-left orientation), white so the renderer can tint it. */
export function paintCorner(): Pixels {
  const p = new Pixels(6, 6);
  p.grid(['oooooo', 'owwwwo', 'owoooo', 'owo...', 'owo...', 'ooo...'], { w: 0xffffff }, 0, 0, false);
  return p;
}

/** Soft halo in stepped rings for the boosted glow; white, tinted and added by the renderer. */
export function paintGlow(): Pixels {
  const p = new Pixels(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const r = Math.hypot(x + 0.5 - 8, y + 0.5 - 8) / 8;
      if (r >= 1) continue;
      p.set(x, y, 0xffffff, Math.round(255 * Math.ceil((1 - r) * 4) * 0.25 * 0.8));
    }
  }
  return p;
}

export function paintPuff(size: number): Pixels {
  const p = new Pixels(size + 2, size + 2);
  const c = (size + 2) / 2;
  disc(p, c, c, size / 2, SMOKE.dark);
  disc(p, c - 0.5, c - 0.5, size / 2 - 0.6, SMOKE.light);
  p.outline(mix(OUTLINE, SMOKE.dark, 0.4));
  return p;
}

export function paintStar(): Pixels {
  const p = new Pixels(5, 5);
  p.grid(['..w..', '.www.', 'wwwww', '.www.', '..w..'], { w: 0xffffff }, 0, 0, false);
  return p;
}

export function paintCoin(): Pixels {
  const p = new Pixels(5, 5);
  p.grid(['.ooo.', 'ohyyo', 'oyydo', 'oyddo', '.ooo.'], { h: 0xfff4b0, y: ARROW, d: 0xc89010 }, 0, 0, false);
  return p;
}

export function paintWhite(): Pixels {
  const p = new Pixels(2, 2);
  p.rect(0, 0, 2, 2, 0xffffff);
  return p;
}

// ── Items ────────────────────────────────────────────────────────────────

/** An item icon with palette roles in the red channel, for the shader to colour. 14x14. */
export function paintItemRoles(shape: number): Pixels {
  const p = new Pixels(ICON_OUT, ICON_OUT);
  const rows = shapeOf(shape);
  const filled = (x: number, y: number): boolean => {
    const ch = rows[y]?.[x];
    return ch !== undefined && ch !== '.';
  };
  for (let y = -1; y <= rows.length; y++) {
    for (let x = -1; x <= rows.length; x++) {
      const ch = rows[y]?.[x];
      let role = ch !== undefined && ch !== '.' ? roleIndex(ch) : 0;
      if (role === 0 && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) role = 6;
      if (role) p.setRaw(x + 1, y + 1, role, 0, 0, 255);
    }
  }
  return p;
}

/** The zoomed-out item: a tiny gem in the item's colours, role-encoded like `paintItemRoles`. */
export function paintItemLoRoles(): Pixels {
  const p = new Pixels(4, 4);
  const rows = ['.oo.', 'obao', 'oaco', '.oo.'];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const ch = rows[y]![x]!;
    if (ch !== '.') p.setRaw(x, y, roleIndex(ch), 0, 0, 255);
  }
  return p;
}

/** A coloured item icon for the DOM. 14x14. */
export function paintItem(shape: number, c0: number, c1: number, c2: number): Pixels {
  const p = new Pixels(ICON_OUT, ICON_OUT);
  p.grid(shapeOf(shape), itemRoles(c0, c1, c2), 1, 1);
  return p;
}

export const SHAPE_COUNT = SHAPES.length;

/** A 16x16 toolbar icon for a building kind. */
export function paintKindIcon(kind: number): Pixels {
  if (kind === Kind.belt || kind === Kind.express) return paintBelt(kind === Kind.express, 0, 0, TILE);
  if (kind === Kind.splitter) return paintSplitter(0, TILE);
  if (kind === Kind.sorter) return paintSorter(0, TILE);
  if (kind === Kind.tunnel) {
    const p = paintBelt(false, 0, 0, TILE);
    p.blit(paintPortal(false, TILE), 0, 0);
    return p;
  }
  if (kind === Kind.hall) {
    const p = new Pixels(TILE, TILE);
    for (let y = 7; y <= 13; y++) for (let x = 1; x <= 14; x++) p.set(x, y, x % 3 === 0 || y % 3 === 0 ? GLASS.frame : GLASS.main);
    for (let y = 2; y <= 7; y++) {
      for (let x = 3; x <= 12; x++) {
        const r = Math.hypot(x + 0.5 - 8, y + 0.5 - 8);
        if (r <= 6) p.set(x, y, r > 5 || x === 7 || x === 8 ? GLASS.frame : GLASS.light);
      }
    }
    p.rect(7, 0, 1, 3, METAL.shine);
    p.rect(8, 0, 2, 1, ORANGE.main);
    p.rect(7, 10, 2, 4, 0x14161f);
    p.rect(1, 14, 14, 1, 0xb8ae96);
    p.outline();
    return p;
  }
  return paintMachine(kind, 0);
}

// ── Ground ───────────────────────────────────────────────────────────────

/** Order of raw resources in the map (deposit+1): iron_ore, copper_ore, coal, stone, log, cotton, sand, clay. */
const ROCK = ['.bb..', 'bsaa.', 'aaasc', '.ccc.'];
const NUGGET = ['bs.', 'aac'];
const TREE = ['...gggg...', '..gGGggg..', '.gGGgggdg.', '.gGggggdg.', '.ggggggdd.', '..gggddd..', '...dddd...', '....tt....', '....tt....'];
const COTTON = ['.w.w.', 'wgwgw', '.ggg.', '..t..'];
const SPOTS = [
  [[1, 1], [8, 3], [3, 8]],
  [[2, 2], [8, 8], [9, 1]],
  [[1, 7], [7, 2], [6, 9]],
  [[3, 3], [9, 6], [2, 9]],
] as const;
const TREE_PAL = { g: 0x3d8a3a, G: 0x6cc05a, d: 0x25602a, t: 0x8a4a2a };
const COTTON_PAL = { w: 0xffffff, g: 0x3d8a3a, t: 0x25602a };
const ROCKS: readonly Readonly<Record<string, number>>[] = [
  { b: 0x9a8a80, a: 0x6e6058, c: 0x463c38, s: 0xd07a4a },
  { b: 0x8a7a6a, a: 0x62564a, c: 0x3e362e, s: 0x3ac0a0 },
  { b: 0x4a4a58, a: 0x2e2e38, c: 0x1a1a22, s: 0x9a9ab4 },
  { b: 0xb0b4bc, a: 0x8a8e98, c: 0x5e626c, s: 0xd8dce2 },
];
const SAND = { light: 0xe8d4a0, main: 0xc8a870, dark: 0xa88a58 };
const CLAY = { b: 0xd08060, a: 0xa85a40, c: 0x6a3424, s: 0xe8a080 };

/** Deposit colour for the zoomed-out ground and the minimap feel: [main, light]. */
export const DEPOSIT_COLORS: readonly (readonly [number, number])[] = [
  [0x8a7266, 0xd07a4a],
  [0x7a6a5a, 0x3ac0a0],
  [0x2e2e38, 0x9a9ab4],
  [0x9a9ea8, 0xd8dce2],
  [0x3d8a3a, 0x6cc05a],
  [0xd8dcd0, 0xffffff],
  [0xc8a870, 0xe8d4a0],
  [0xa85a40, 0xe8a080],
];

function groundTile(p: Pixels, ox: number, oy: number, size: number, variant: number): void {
  const cell = variant === 3 ? NAVY.cellLight : variant === 2 ? NAVY.cellAlt : NAVY.cell;
  p.rect(ox, oy, size, size, cell);
  p.rect(ox, oy, size - 1, 1, mix(cell, NAVY.cellLight, 0.6));
  p.rect(ox, oy, 1, size - 1, mix(cell, NAVY.cellLight, 0.6));
  p.rect(ox + size - 1, oy, 1, size, NAVY.line);
  p.rect(ox, oy + size - 1, size, 1, NAVY.line);
  if (size === LO) return;
  if (variant === 1) {
    p.set(ox + 4, oy + 9, NAVY.speck);
    p.set(ox + 11, oy + 5, NAVY.speck);
  } else if (variant === 2) {
    p.set(ox + 7, oy + 7, NAVY.speck);
  } else if (variant === 3) {
    p.set(ox + 3, oy + 4, NAVY.line);
    p.set(ox + 4, oy + 5, NAVY.line);
    p.set(ox + 5, oy + 5, NAVY.line);
  }
}

function deposit(p: Pixels, ox: number, oy: number, size: number, res: number, variant: number): void {
  const spots = SPOTS[variant % SPOTS.length]!;
  if (size === LO) {
    const [main, light] = DEPOSIT_COLORS[res]!;
    if (res === 4) {
      disc(p, ox + 4, oy + 3.5, 2.5, main);
      p.set(ox + 3, oy + 2, light);
      p.set(ox + 4, oy + 6, 0x8a4a2a);
      return;
    }
    for (const [sx, sy] of spots) {
      const x = ox + 1 + Math.floor(sx / 2);
      const y = oy + 1 + Math.floor(sy / 2);
      p.rect(x, y, 2, 2, main);
      p.set(x, y, light);
    }
    return;
  }
  if (res === 4) {
    p.grid(TREE, TREE_PAL, ox + 3 + (variant % 2), oy + 3 + (variant % 3));
    return;
  }
  if (res === 5) {
    for (const [sx, sy] of spots) p.grid(COTTON, COTTON_PAL, ox + sx + 1, oy + sy + 1);
    return;
  }
  if (res === 6) {
    for (const [sx, sy] of spots) {
      p.rect(ox + sx + 1, oy + sy + 2, 4, 1, SAND.main);
      p.rect(ox + sx + 2, oy + sy + 1, 2, 1, SAND.light);
      p.set(ox + sx + 4, oy + sy + 3, SAND.dark);
      p.set(ox + sx, oy + sy + 3, SAND.dark);
    }
    return;
  }
  const pal = res === 7 ? CLAY : ROCKS[res]!;
  const shape = res === 2 || res === 7 ? NUGGET : ROCK;
  for (const [sx, sy] of spots) p.grid(shape, pal, ox + sx + 1, oy + sy + 1);
}

export const GROUND_VARIANTS = 4;
export const DEPOSIT_VARIANTS = 4;
export const RESOURCES = 8;

/**
 * Ground sheet read by the ground shader: row 0 holds the plain tile variants, row 1 + r holds the
 * decorations of resource r (alpha), one column per variant.
 */
export function paintGroundSheet(size: number): Pixels {
  const p = new Pixels(size * GROUND_VARIANTS, size * (1 + RESOURCES));
  for (let v = 0; v < GROUND_VARIANTS; v++) groundTile(p, v * size, 0, size, v);
  for (let r = 0; r < RESOURCES; r++) {
    for (let v = 0; v < DEPOSIT_VARIANTS; v++) deposit(p, v * size, (1 + r) * size, size, r, v);
  }
  return p;
}
