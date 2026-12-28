import { Kind } from '../core/ids';
import { Pixels } from './pixels';
import { SHAPES } from './shapes';
import {
  BELT_FRAMES,
  LAMP_COLORS,
  LO,
  MACHINE_FRAMES,
  TILE,
  paintArrow,
  paintBelt,
  paintCoin,
  paintCorner,
  paintGlow,
  paintGroundSheet,
  paintItemLoRoles,
  paintItemRoles,
  paintLamp,
  paintMachine,
  paintMachineLo,
  paintPortal,
  paintPuff,
  paintSorter,
  paintSplitter,
  paintStar,
  paintWhite,
} from './sprites';

/** A rectangle of the atlas, in texels. */
export interface Sprite {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Everything drawn at one texel density (16 or 8 texels per tile). */
export interface SpriteSet {
  readonly res: number;
  /** [express ? 1 : 0][shape][frame] */
  readonly belt: readonly (readonly (readonly Sprite[])[])[];
  /** Belt-layer art of splitter and sorter, per kind, per belt frame. */
  readonly floor: Readonly<Record<number, readonly Sprite[]>>;
  /** Tunnel mouths: [entrance, exit]. */
  readonly portal: readonly Sprite[];
  /** Per kind, per machine frame (hi) or a single sprite repeated (lo). */
  readonly machine: Readonly<Record<number, readonly Sprite[]>>;
  readonly arrow: Sprite;
  /** Per shape (hi); one shared gem (lo). */
  readonly item: readonly Sprite[];
  readonly ground: Sprite;
}

export interface Atlas {
  readonly pixels: Pixels;
  readonly hi: SpriteSet;
  readonly lo: SpriteSet;
  readonly lamp: readonly Sprite[];
  readonly corner: Sprite;
  readonly glow: Sprite;
  readonly puffs: readonly Sprite[];
  readonly star: Sprite;
  readonly coin: Sprite;
  readonly white: Sprite;
}

const SIZE = 512;
const PAD = 1;

/** Shelf packer; the sprites are small and added in a sensible order. */
class Packer {
  readonly pixels = new Pixels(SIZE, SIZE);
  private x = 0;
  private y = 0;
  private row = 0;

  add(p: Pixels): Sprite {
    if (this.x + p.w > SIZE) {
      this.x = 0;
      this.y += this.row + PAD;
      this.row = 0;
    }
    if (this.y + p.h > SIZE) throw new Error('Sprite atlas is full');
    const s = { x: this.x, y: this.y, w: p.w, h: p.h };
    this.pixels.blit(p, this.x, this.y);
    this.x += p.w + PAD;
    this.row = Math.max(this.row, p.h);
    return s;
  }
}

const MACHINE_KINDS = [
  Kind.extractor,
  Kind.furnace,
  Kind.press,
  Kind.lathe,
  Kind.loom,
  Kind.assembler,
  Kind.vat,
  Kind.depot,
  Kind.drive,
  Kind.rail,
  Kind.hall,
] as const;

function frames(n: number, paint: (frame: number) => Pixels, pack: Packer): Sprite[] {
  const out: Sprite[] = [];
  for (let f = 0; f < n; f++) out.push(pack.add(paint(f)));
  return out;
}

function spriteSet(pack: Packer, res: number): SpriteSet {
  const ground = pack.add(paintGroundSheet(res));
  const belt = [false, true].map((express) => [0, 1, 2].map((shape) => frames(BELT_FRAMES, (f) => paintBelt(express, shape, f, res), pack)));
  const floor: Record<number, Sprite[]> = {
    [Kind.splitter]: frames(BELT_FRAMES, (f) => paintSplitter(f, res), pack),
    [Kind.sorter]: frames(BELT_FRAMES, (f) => paintSorter(f, res), pack),
  };
  const portal = [pack.add(paintPortal(false, res)), pack.add(paintPortal(true, res))];
  const machine: Record<number, Sprite[]> = {};
  for (const kind of MACHINE_KINDS) {
    if (res === TILE) {
      machine[kind] = frames(MACHINE_FRAMES, (f) => paintMachine(kind, f), pack);
    } else {
      const s = pack.add(paintMachineLo(kind));
      machine[kind] = Array.from({ length: MACHINE_FRAMES }, () => s);
    }
  }
  const arrow = pack.add(paintArrow(res));
  const item = res === TILE ? SHAPES.map((_, i) => pack.add(paintItemRoles(i))) : [pack.add(paintItemLoRoles())];
  return { res, belt, floor, portal, machine, arrow, item, ground };
}

/** Paints the whole atlas. Pure CPU work on plain arrays; kept for re-upload after a context loss. */
export function buildAtlas(): Atlas {
  const pack = new Packer();
  const hi = spriteSet(pack, TILE);
  const lo = spriteSet(pack, LO);
  return {
    pixels: pack.pixels,
    hi,
    lo,
    lamp: LAMP_COLORS.map((c) => pack.add(paintLamp(c))),
    corner: pack.add(paintCorner()),
    glow: pack.add(paintGlow()),
    puffs: [3, 5, 7].map((s) => pack.add(paintPuff(s))),
    star: pack.add(paintStar()),
    coin: pack.add(paintCoin()),
    white: pack.add(paintWhite()),
  };
}
