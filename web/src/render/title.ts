import { BLUE, BRICK, LAMP, METAL, NAVY, ORANGE, OUTLINE, SMOKE, css, darken, lighten, mix } from './palette';
import { Pixels } from './pixels';

/** Art resolution; the canvas shows it at the largest integer scale that fits. */
const W = 200;
const H = 80;

type Tone = { readonly main: number; readonly light: number; readonly dark: number };
const GREEN: Tone = { main: LAMP.working, light: lighten(LAMP.working, 0.35), dark: darken(LAMP.working, 0.4) };
const FOREARM = mix(METAL.main, BLUE.dark, 0.5);
/** Belt cargo: phase along the belt (0..1) and colour. */
const ITEMS: readonly [number, Tone][] = [
  [0.1, ORANGE],
  [0.6, GREEN],
];

const CELL = 3;
const GLYPH_H = 21;
const LY = 36;
const GAP = 4;

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  P: ['#####.', '##..##', '##..##', '#####.', '##....', '##....', '##....'],
  I: ['####', '.##.', '.##.', '.##.', '.##.', '.##.', '####'],
  X: ['##..##', '##..##', '.####.', '..##..', '.####.', '##..##', '##..##'],
  E: ['######', '##....', '##....', '#####.', '##....', '##....', '######'],
  M: ['##...##', '###.###', '#######', '##.#.##', '##...##', '##...##', '##...##'],
  B: ['#####.', '##..##', '##..##', '#####.', '##..##', '##..##', '#####.'],
  Y: ['##..##', '##..##', '.####.', '..##..', '..##..', '..##..', '..##..'],
};

/** `null` tone marks the L, which the arm builds from blocks. */
const WORD: readonly { readonly ch: string; readonly tone: Tone | null }[] = [
  { ch: 'P', tone: BLUE },
  { ch: 'I', tone: BLUE },
  { ch: 'X', tone: BLUE },
  { ch: 'E', tone: ORANGE },
  { ch: 'M', tone: ORANGE },
  { ch: 'B', tone: BLUE },
  { ch: 'L', tone: null },
  { ch: 'Y', tone: ORANGE },
];
const L_WIDTH = 6 * CELL;

const LETTER_X: number[] = [];
{
  const widths = WORD.map((l) => (l.tone ? (GLYPHS[l.ch]?.[0]?.length ?? 0) * CELL : L_WIDTH));
  let x = Math.floor((W - (widths.reduce((a, b) => a + b, 0) + GAP * (WORD.length - 1))) / 2);
  for (const w of widths) {
    LETTER_X.push(x);
    x += w + GAP;
  }
}
const B_X = LETTER_X[5]!;
const L_X = LETTER_X[6]!;
const Y_X = LETTER_X[7]!;

// Intro timeline, seconds.
const DROP_STAGGER = 0.11;
const DROP_DUR = 0.5;
const DROP_FROM = LY + 30;
const BUILD_START = 1.3;
const BLOCK_DUR = 0.85;
const RETURN_DUR = 0.6;
/** Any time past the intro: the settled logo used for reduced motion. */
const STATIC_T = 20;

const BLOCK_W = 6;
const BLOCK_H = 7;
/** L blocks in placing order (foot first, then up the stem); the last two stay on the pickup pads. */
const SLOTS: readonly number[] = [L_X, LY + 14, L_X + 6, LY + 14, L_X + 12, LY + 14, L_X, LY + 7, L_X, LY];
const L_BLOCKS = SLOTS.length / 2;
const BLOCK_TONES: readonly Tone[] = [METAL, BLUE, ORANGE, GREEN, METAL, ORANGE, BLUE];
const PAD_A_X = B_X + 10;
const PAD_B_X = B_X + 2;
const PAD_Y = LY - 9;

const FACTORY_X = LETTER_X[0]! - 1;
const FACTORY_Y = LY - 22;
const SMOKE_X = FACTORY_X + 2;
const SMOKE_Y = FACTORY_Y - 2;
const GEAR_X = LETTER_X[1]! + 6;
const GEAR_Y = LY - 11;
const GEAR_R = 9;
const GEAR_TEETH = 8;

const BX0 = 11;
const BX1 = W - 12;
const BY0 = LY + 26;
const BY1 = BY0 + 11;
const BELT_SPEED = 12;
const ROLLER_R = 2.5;
const ITEM_Y = BY0 - 3;
const ITEM_X0 = BX0 + 3;
const ITEM_SPAN = BX1 - 5 - ITEM_X0;

const SHOULDER_X = Y_X + 9;
const SHOULDER_Y = LY - 13;
const ARM1 = 22;
const ARM2 = 22;
const IDLE_X = L_X + 6;
const IDLE_Y = LY - 10;
const PICK_X = PAD_A_X + 3;
const PICK_Y = PAD_Y - 2;
const HOVER = 6;

const FACTORY_ROWS: readonly string[] = [
  '.smk..............',
  '.smk..............',
  '.rrr..............',
  '.smk..............',
  '.smk..............',
  '.smk..............',
  '.smk......l......l',
  '.smk.....lb.....lb',
  '.smk....lbb....lbb',
  '.smk...lbbb...lbbb',
  '.smk..lbbbb..lbbbb',
  '.smk.lbbbbb.lbbbbb',
  'llllllllllllllllld',
  'bbxbbbbxbbbbxbbbbd',
  'bbwwbbbbwwbbbbwwbd',
  'bbwvbbbbwvbbbbwvbd',
  'xbbbbxbbbbbxbbbbxd',
  'bbbbbbbggbbbbbbbbd',
  'bxbbbbbggbbbxbbbbd',
  'dddddddggddddddddd',
];
const FACTORY_PALETTE: Readonly<Record<string, number>> = {
  b: BRICK.main,
  l: BRICK.light,
  d: BRICK.dark,
  x: BRICK.dark,
  s: METAL.light,
  m: METAL.main,
  k: METAL.dark,
  g: METAL.shadow,
  r: ORANGE.main,
  w: BLUE.light,
  v: BLUE.main,
};

function hash2(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number): number => {
  const p = clamp01(v);
  return p * p * (3 - 2 * p);
};
const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

function bounce(v: number): number {
  const n = 7.5625;
  const d = 2.75;
  let p = clamp01(v);
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
}

/** Background grid: 8-px cells with a dark seam on their top and left. Grid cell coordinates are unbounded. */
function cellColor(gx: number, gy: number): number {
  const h = hash2(gx, gy);
  return h % 7 === 0 ? NAVY.cellLight : h % 3 === 0 ? NAVY.cellAlt : NAVY.cell;
}
function bgColor(x: number, y: number): number {
  const gx = Math.floor(x / 8);
  const gy = Math.floor(y / 8);
  const lx = x - gx * 8;
  const ly = y - gy * 8;
  if (lx === 0 || ly === 0) return NAVY.line;
  const c = cellColor(gx, gy);
  return c === NAVY.cellLight && lx === 1 && ly === 1 ? NAVY.speck : c;
}

function buildLetter(rows: readonly string[], tone: Tone): Pixels {
  const gw = (rows[0]?.length ?? 0) * CELL;
  const filled = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < gw && y < GLYPH_H && rows[Math.floor(y / CELL)]?.[Math.floor(x / CELL)] === '#';
  const p = new Pixels(gw + 4, GLYPH_H + 4);
  const upper = mix(tone.main, tone.light, 0.4);
  const seam = mix(tone.main, tone.dark, 0.6);
  for (let y = -2; y < GLYPH_H + 2; y++) {
    for (let x = -2; x < gw + 2; x++) {
      if (filled(x, y)) {
        let c = y < 10 ? upper : tone.main;
        if (y === 10) c = seam;
        else if (!filled(x, y - 1)) c = tone.light;
        else if (!filled(x, y + 1)) c = tone.dark;
        else if (!filled(x + 1, y)) c = mix(c, tone.dark, 0.5);
        else if (!filled(x - 1, y)) c = mix(c, tone.light, 0.5);
        p.set(x + 2, y + 2, c);
        continue;
      }
      let edge = false;
      for (let dy = -2; dy <= 2 && !edge; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= 3 && filled(x + dx, y + dy)) {
            edge = true;
            break;
          }
        }
      }
      if (edge) p.set(x + 2, y + 2, OUTLINE);
    }
  }
  const rivet = lighten(tone.light, 0.5);
  for (const cy of [1, 5]) {
    for (let cx = 0; cx * CELL < gw; cx += 2) {
      if (!filled(cx * CELL, cy * CELL)) continue;
      const px = cx * CELL + 3;
      const py = cy * CELL + 3;
      p.set(px, py, rivet);
      p.set(px, py + 1, tone.dark);
    }
  }
  return p;
}

function buildFactory(): Pixels {
  const p = new Pixels(20, FACTORY_ROWS.length + 2);
  p.grid(FACTORY_ROWS, FACTORY_PALETTE, 1, 1);
  return p;
}

function disc(p: Pixels, cx: number, cy: number, r: number, c: number): void {
  const R = Math.ceil(r);
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r + 0.3) p.set(cx + dx, cy + dy, c);
  }
}

/** Stamps a (2r+1)-square along the segment: a chunky pixel limb. */
function thick(p: Pixels, x0: number, y0: number, x1: number, y1: number, r: number, c: number): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / n);
    const y = Math.round(y0 + ((y1 - y0) * i) / n);
    p.rect(x - r, y - r, 2 * r + 1, 2 * r + 1, c);
  }
}

function block(p: Pixels, x: number, y: number, tone: Tone, outline: boolean): void {
  if (outline) p.rect(x - 1, y - 1, BLOCK_W + 2, BLOCK_H + 2, OUTLINE);
  p.rect(x, y, BLOCK_W, BLOCK_H, tone.main);
  p.rect(x, y, BLOCK_W, 1, tone.light);
  p.rect(x, y + 1, 1, BLOCK_H - 2, tone.light);
  p.rect(x, y + BLOCK_H - 1, BLOCK_W, 1, tone.dark);
  p.rect(x + BLOCK_W - 1, y + 1, 1, BLOCK_H - 2, tone.dark);
  p.set(x + 2, y + 2, lighten(tone.light, 0.5));
}

const gearMask = new Uint8Array((GEAR_R * 2 + 1) ** 2);

function drawGear(p: Pixels, cx: number, cy: number, rot: number): void {
  const side = GEAR_R * 2 + 1;
  for (let dy = -GEAR_R; dy <= GEAR_R; dy++) {
    for (let dx = -GEAR_R; dx <= GEAR_R; dx++) {
      const r = Math.hypot(dx, dy);
      const a = (Math.atan2(dy, dx) - rot) * (GEAR_TEETH / (Math.PI * 2));
      const tooth = a - Math.floor(a) < 0.5;
      gearMask[(dy + GEAR_R) * side + dx + GEAR_R] = r <= 5.3 || (r <= 7.6 && tooth) ? 1 : 0;
    }
  }
  const on = (dx: number, dy: number): boolean =>
    dx >= -GEAR_R && dx <= GEAR_R && dy >= -GEAR_R && dy <= GEAR_R && gearMask[(dy + GEAR_R) * side + dx + GEAR_R] === 1;
  for (let dy = -GEAR_R; dy <= GEAR_R; dy++) {
    for (let dx = -GEAR_R; dx <= GEAR_R; dx++) {
      if (!on(dx, dy)) {
        if (on(dx - 1, dy) || on(dx + 1, dy) || on(dx, dy - 1) || on(dx, dy + 1)) p.set(cx + dx, cy + dy, OUTLINE);
        continue;
      }
      const r = Math.hypot(dx, dy);
      const lit = dx + dy;
      let c: number;
      if (r < 1.6) c = OUTLINE;
      else if (r < 2.6) c = METAL.light;
      else if (r < 3.5) c = METAL.dark;
      else c = lit < -r * 0.5 ? METAL.light : lit > r * 0.5 ? METAL.dark : METAL.main;
      p.set(cx + dx, cy + dy, c);
    }
  }
}

function drawSmoke(p: Pixels, t: number, yOff: number): void {
  const puffs = 5;
  const life = 3;
  for (let k = 0; k < puffs; k++) {
    const age = (t + (k * life) / puffs) % life;
    const q = age / life;
    const cx = Math.round(SMOKE_X + q * 9 + Math.sin(age * 2.3 + k * 1.7));
    const cy = Math.round(SMOKE_Y + yOff - q * 11);
    const r = 1.2 + q * 2.6;
    const c = q < 0.45 ? SMOKE.light : SMOKE.dark;
    const fade = q > 0.6 ? ((q - 0.6) / 0.4) * 256 : 0;
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > r * r + 0.3) continue;
        if ((hash2(cx + dx + k * 31, cy + dy) & 255) < fade) continue;
        p.set(cx + dx, cy + dy, c);
      }
    }
  }
}

function drawBelt(p: Pixels, t: number): void {
  p.rect(BX0, BY0, BX1 - BX0 + 1, BY1 - BY0 + 1, OUTLINE);
  p.set(BX0, BY0, bgColor(BX0, BY0));
  p.set(BX1, BY0, bgColor(BX1, BY0));
  p.set(BX0, BY1, bgColor(BX0, BY1));
  p.set(BX1, BY1, bgColor(BX1, BY1));
  const x0 = BX0 + 2;
  const w = BX1 - BX0 - 3;
  const top = BY0 + 2;
  const off = Math.floor(t * BELT_SPEED);
  for (let x = x0; x < x0 + w; x++) p.set(x, top, (((x - off) % 4) + 4) % 4 === 0 ? METAL.main : METAL.light);
  p.rect(x0, top + 1, w, 1, METAL.dark);
  p.rect(x0, top + 2, w, 5, METAL.deep);
  p.rect(x0, top + 7, w, 1, METAL.shadow);
  const ry = top + 4;
  const spin = (t * BELT_SPEED) / ROLLER_R;
  const sx = Math.round(Math.cos(spin) * 1.6);
  const sy = Math.round(Math.sin(spin) * 1.6);
  for (let cx = BX0 + 6; cx <= BX1 - 6; cx += 10) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
        p.set(cx + dx, ry + dy, dx + dy <= -2 ? METAL.light : dx + dy >= 2 ? METAL.dark : METAL.main);
      }
    }
    p.set(cx, ry, METAL.shadow);
    p.set(cx + sx, ry + sy, METAL.shine);
  }
  for (const [phase, tone] of ITEMS) {
    const x = ITEM_X0 + Math.floor((t * BELT_SPEED + phase * ITEM_SPAN) % ITEM_SPAN);
    p.rect(x - 1, ITEM_Y - 1, 5, 5, OUTLINE);
    p.rect(x, ITEM_Y, 3, 3, tone.main);
    p.set(x, ITEM_Y, tone.light);
    p.set(x + 2, ITEM_Y + 2, tone.dark);
  }
}

// Arm state written by `armAt` / `solveIK`; module scratch so the frame loop allocates nothing.
let tipX = 0;
let tipY = 0;
let grip = 0;
let held = -1;
let elbowX = 0;
let elbowY = 0;

const slotTipX = (k: number): number => SLOTS[k * 2]! + 3;
const slotTipY = (k: number): number => SLOTS[k * 2 + 1]! - 2;

function moveTip(ax: number, ay: number, bx: number, by: number, v: number): void {
  const e = smooth(v);
  tipX = lerp(ax, bx, e);
  tipY = lerp(ay, by, e);
}

function armAt(t: number): void {
  const idleY = IDLE_Y + Math.sin(t * 2.2) * 1.2;
  grip = 0;
  held = -1;
  const rel = t - BUILD_START;
  if (rel < 0) {
    tipX = IDLE_X;
    tipY = idleY;
    return;
  }
  const k = Math.floor(rel / BLOCK_DUR);
  if (k >= L_BLOCKS) {
    const last = L_BLOCKS - 1;
    moveTip(slotTipX(last), slotTipY(last) - HOVER, IDLE_X, idleY, (rel - L_BLOCKS * BLOCK_DUR) / RETURN_DUR);
    return;
  }
  const f = rel / BLOCK_DUR - k;
  const fromX = k === 0 ? IDLE_X : slotTipX(k - 1);
  const fromY = k === 0 ? idleY : slotTipY(k - 1) - HOVER;
  const sx = slotTipX(k);
  const sy = slotTipY(k);
  if (f < 0.25) moveTip(fromX, fromY, PICK_X, PICK_Y - HOVER, f / 0.25);
  else if (f < 0.35) moveTip(PICK_X, PICK_Y - HOVER, PICK_X, PICK_Y, (f - 0.25) / 0.1);
  else if (f < 0.85) {
    held = k;
    grip = clamp01((f - 0.35) / 0.05);
    if (f < 0.4) moveTip(PICK_X, PICK_Y, PICK_X, PICK_Y, 1);
    else if (f < 0.5) moveTip(PICK_X, PICK_Y, PICK_X, PICK_Y - HOVER, (f - 0.4) / 0.1);
    else if (f < 0.75) moveTip(PICK_X, PICK_Y - HOVER, sx, sy - HOVER, (f - 0.5) / 0.25);
    else moveTip(sx, sy - HOVER, sx, sy, (f - 0.75) / 0.1);
  } else if (f < 0.9) {
    grip = 1 - (f - 0.85) / 0.05;
    moveTip(sx, sy, sx, sy, 1);
  } else moveTip(sx, sy, sx, sy - HOVER, (f - 0.9) / 0.1);
}

/** Two-link IK with the elbow on the upper side. */
function solveIK(sx: number, sy: number, tx: number, ty: number): void {
  const dx = tx - sx;
  const dy = ty - sy;
  const d = Math.min(Math.max(Math.hypot(dx, dy), 1e-3), ARM1 + ARM2 - 1e-3);
  const phi = Math.atan2(dy, dx);
  const a = Math.acos(Math.max(-1, Math.min(1, (ARM1 * ARM1 + d * d - ARM2 * ARM2) / (2 * ARM1 * d))));
  const s = Math.sin(phi + a) <= Math.sin(phi - a) ? a : -a;
  elbowX = sx + ARM1 * Math.cos(phi + s);
  elbowY = sy + ARM1 * Math.sin(phi + s);
}

function drawArm(p: Pixels, t: number, yOff: number): void {
  // Base plate on top of the Y, and the turret.
  const plateY = LY - 6 + yOff;
  p.rect(Y_X - 1, plateY - 2, L_WIDTH + 3, 7, OUTLINE);
  p.rect(SHOULDER_X - 5, SHOULDER_Y - 1 + yOff, 11, 10, OUTLINE);
  p.rect(Y_X + 1, plateY, L_WIDTH - 1, 1, METAL.light);
  p.rect(Y_X + 1, plateY + 1, L_WIDTH - 1, 1, METAL.main);
  p.rect(Y_X + 1, plateY + 2, L_WIDTH - 1, 1, METAL.dark);
  const turY = SHOULDER_Y + 1 + yOff;
  p.rect(SHOULDER_X - 3, turY, 7, 6, METAL.main);
  p.rect(SHOULDER_X - 3, turY, 1, 6, METAL.light);
  p.rect(SHOULDER_X + 3, turY, 1, 6, METAL.dark);
  p.set(SHOULDER_X + 2, turY + 2, ORANGE.light);

  armAt(t);
  const sx = SHOULDER_X;
  const sy = SHOULDER_Y + yOff;
  const tx = Math.round(tipX);
  const ty = Math.round(tipY) + yOff;
  solveIK(sx, sy, tx, ty);
  const ex = Math.round(elbowX);
  const ey = Math.round(elbowY);
  const o = grip < 0.5 ? 1 : 0;
  const fl = tx - 4 - o;
  const fr = tx + 3 + o;

  thick(p, sx, sy, ex, ey, 2, OUTLINE);
  thick(p, ex, ey, tx, ty - 1, 2, OUTLINE);
  p.rect(tx - 2, ty - 2, 5, 4, OUTLINE);
  p.rect(fl - 1, ty, fr - fl + 3, 3, OUTLINE);
  p.rect(fl - 1, ty + 1, 3, 6, OUTLINE);
  p.rect(fr - 1, ty + 1, 3, 6, OUTLINE);
  const tone = BLOCK_TONES[held];
  if (tone) block(p, tx - 3, ty + 2, tone, true);

  thick(p, sx, sy, ex, ey, 1, METAL.main);
  thick(p, sx, sy - 1, ex, ey - 1, 0, METAL.light);
  thick(p, ex, ey, tx, ty - 1, 1, FOREARM);
  thick(p, ex, ey - 1, tx, ty - 2, 0, METAL.light);
  p.rect(tx - 1, ty - 1, 3, 2, METAL.dark);
  p.rect(fl, ty + 1, fr - fl + 1, 1, METAL.main);
  p.rect(fl, ty + 2, 1, 4, METAL.light);
  p.rect(fr, ty + 2, 1, 4, METAL.main);

  disc(p, sx, sy, 3, OUTLINE);
  disc(p, sx, sy, 2, METAL.dark);
  p.set(sx, sy, ORANGE.light);
  disc(p, ex, ey, 2.6, OUTLINE);
  disc(p, ex, ey, 1.6, METAL.main);
  p.set(ex, ey, BLUE.light);
}

function drawL(p: Pixels, t: number): void {
  let placed = 0;
  while (placed < L_BLOCKS && t >= BUILD_START + (placed + 0.85) * BLOCK_DUR) placed++;
  for (let k = placed; k < L_BLOCKS; k++) {
    const x = SLOTS[k * 2]!;
    const y = SLOTS[k * 2 + 1]!;
    p.rect(x, y, BLOCK_W, BLOCK_H, NAVY.line);
    for (let i = 0; i < BLOCK_W; i += 2) {
      p.set(x + i, y, NAVY.speck);
      p.set(x + i, y + BLOCK_H - 1, NAVY.speck);
    }
  }
  for (let k = 0; k < placed; k++) p.rect(SLOTS[k * 2]! - 2, SLOTS[k * 2 + 1]! - 2, BLOCK_W + 4, BLOCK_H + 4, OUTLINE);
  for (let k = 0; k < placed; k++) block(p, SLOTS[k * 2]!, SLOTS[k * 2 + 1]!, BLOCK_TONES[k]!, false);
}

/** The two pickup pads on top of the B: after each pick the waiting block slides over and a new one drops in. */
function drawPads(p: Pixels, t: number, yOff: number): void {
  let picked = 0;
  while (picked < L_BLOCKS && t >= BUILD_START + (picked + 0.35) * BLOCK_DUR) picked++;
  const next = BLOCK_TONES[picked];
  const after = BLOCK_TONES[picked + 1];
  if (picked === 0) {
    if (next) block(p, PAD_A_X, PAD_Y + yOff, next, true);
    if (after) block(p, PAD_B_X, PAD_Y + yOff, after, true);
    return;
  }
  const since = t - (BUILD_START + (picked - 1 + 0.35) * BLOCK_DUR);
  if (next) block(p, Math.round(lerp(PAD_B_X, PAD_A_X, smooth((since - 0.1) / 0.25))), PAD_Y, next, true);
  if (after && since > 0.2) block(p, PAD_B_X, Math.round(lerp(-BLOCK_H - 2, PAD_Y, bounce((since - 0.2) / 0.35))), after, true);
}

const LETTER_SPRITES: (Pixels | null)[] = WORD.map((l) => {
  const rows = GLYPHS[l.ch];
  return l.tone && rows ? buildLetter(rows, l.tone) : null;
});
const FACTORY = buildFactory();

/** Drop offset of word letter `i` (the L does not drop; letters after it keep their stagger slot). */
function dropOffset(i: number, t: number): number {
  const order = i > 6 ? i - 1 : i;
  return Math.round(-DROP_FROM * (1 - bounce((t - order * DROP_STAGGER) / DROP_DUR)));
}

function paint(p: Pixels, bg: Pixels, t: number): void {
  p.data.set(bg.data);
  const pOff = dropOffset(0, t);
  const bOff = dropOffset(5, t);
  const yOff = dropOffset(7, t);
  drawSmoke(p, t, pOff);
  p.blit(FACTORY, FACTORY_X - 1, FACTORY_Y - 1 + pOff);
  drawGear(p, GEAR_X, GEAR_Y + pOff, t * 0.9);
  drawBelt(p, t);
  for (let i = 0; i < WORD.length; i++) {
    const s = LETTER_SPRITES[i];
    if (s) p.blit(s, LETTER_X[i]! - 2, LY - 2 + dropOffset(i, t));
  }
  drawL(p, t);
  drawPads(p, t, bOff);
  drawArm(p, t, yOff);
}

/**
 * `area`: the element whose box the logo fits into (the canvas itself when absent); the navy grid still
 * fills the whole canvas, so the page can lay a menu over the canvas without covering the logo.
 */
export function mountTitle(canvas: HTMLCanvasElement, opts: { reducedMotion: boolean; area?: HTMLElement }): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('mountTitle: 2D canvas context unavailable');

  const art = new Pixels(W, H);
  const bg = new Pixels(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) bg.set(x, y, bgColor(x, y));
  const image = new ImageData(art.data, W, H);
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const offCtx = off.getContext('2d');
  if (!offCtx) throw new Error('mountTitle: 2D canvas context unavailable');

  const cssCell = { cell: css(NAVY.cell), alt: css(NAVY.cellAlt), light: css(NAVY.cellLight), line: css(NAVY.line), speck: css(NAVY.speck) };
  let scale = 1;
  let ox = 0;
  let oy = 0;
  let clock = 0;

  const draw = (t: number): void => {
    paint(art, bg, t);
    offCtx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, ox, oy, W * scale, H * scale);
  };

  /** The same grid as `bgColor`, continued over the whole canvas outside the art. */
  const paintBackdrop = (): void => {
    const cell = 8 * scale;
    const gx0 = Math.floor(-ox / cell);
    const gx1 = Math.floor((canvas.width - ox) / cell);
    const gy0 = Math.floor(-oy / cell);
    const gy1 = Math.floor((canvas.height - oy) / cell);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const x = ox + gx * cell;
        const y = oy + gy * cell;
        const c = cellColor(gx, gy);
        ctx.fillStyle = c === NAVY.cellLight ? cssCell.light : c === NAVY.cellAlt ? cssCell.alt : cssCell.cell;
        ctx.fillRect(x, y, cell, cell);
        ctx.fillStyle = cssCell.line;
        ctx.fillRect(x, y, cell, scale);
        ctx.fillRect(x, y, scale, cell);
        if (c === NAVY.cellLight) {
          ctx.fillStyle = cssCell.speck;
          ctx.fillRect(x + scale, y + scale, scale, scale);
        }
      }
    }
  };

  const resize = (): void => {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const c = canvas.getBoundingClientRect();
    const a = (opts.area ?? canvas).getBoundingClientRect();
    const ax = (a.left - c.left) * dpr;
    const ay = (a.top - c.top) * dpr;
    const aw = Math.max(1, a.width * dpr);
    const ah = Math.max(1, a.height * dpr);
    // Fill about 90% of the width; big screens keep whole device pixels, small ones may use half steps.
    const fit = Math.min((aw * 0.9) / W, ah / H);
    scale = fit >= 4 ? Math.floor(fit) : Math.max(0.5, Math.floor(fit * 2) / 2);
    ox = Math.floor(ax + (aw - W * scale) / 2);
    oy = Math.floor(ay + (ah - H * scale) / 2);
    paintBackdrop();
    draw(opts.reducedMotion ? STATIC_T : clock);
  };

  let dprQuery: MediaQueryList | null = null;
  const onDprChange = (): void => {
    armDprQuery();
    resize();
  };
  const armDprQuery = (): void => {
    dprQuery?.removeEventListener('change', onDprChange);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprQuery.addEventListener('change', onDprChange);
  };
  armDprQuery();

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  if (opts.area) observer.observe(opts.area);
  if (opts.reducedMotion) {
    return () => {
      observer.disconnect();
      dprQuery?.removeEventListener('change', onDprChange);
    };
  }

  let raf = 0;
  let last = -1;
  const tick = (now: number): void => {
    raf = requestAnimationFrame(tick);
    const dt = last < 0 ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    draw(clock);
  };
  const onVisibility = (): void => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else if (raf === 0) {
      last = -1;
      raf = requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (!document.hidden) raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    raf = 0;
    observer.disconnect();
    dprQuery?.removeEventListener('change', onDprChange);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
