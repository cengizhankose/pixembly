import { OUTLINE } from './palette';

/** A plain RGBA pixel buffer. All art is painted into these; no DOM needed, so tests can run them. */
export class Pixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  set(x: number, y: number, rgb: number, a = 255): void {
    if (!this.inside(x, y)) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = (rgb >> 16) & 255;
    this.data[i + 1] = (rgb >> 8) & 255;
    this.data[i + 2] = rgb & 255;
    this.data[i + 3] = a;
  }

  /** Raw channel write, for role-encoded item sprites. */
  setRaw(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (!this.inside(x, y)) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = a;
  }

  alpha(x: number, y: number): number {
    return this.inside(x, y) ? this.data[(y * this.w + x) * 4 + 3]! : 0;
  }

  rgb(x: number, y: number): number {
    if (!this.inside(x, y)) return 0;
    const i = (y * this.w + x) * 4;
    return (this.data[i]! << 16) | (this.data[i + 1]! << 8) | this.data[i + 2]!;
  }

  rect(x: number, y: number, w: number, h: number, rgb: number, a = 255): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, rgb, a);
  }

  /** Copies `src` with its alpha (opaque pixels only, the art has no partial alpha). */
  blit(src: Pixels, dx: number, dy: number): void {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const i = (y * src.w + x) * 4;
        if (src.data[i + 3] === 0) continue;
        this.setRaw(dx + x, dy + y, src.data[i]!, src.data[i + 1]!, src.data[i + 2]!, src.data[i + 3]!);
      }
    }
  }

  /**
   * Paints a char grid at (ox, oy). '.' is empty, 'o' is the outline colour, any other char looks up
   * `palette`. With `outline`, every empty pixel touching a filled one (4-neighbour) becomes outline:
   * the chunky 16-bit edge.
   */
  grid(rows: readonly string[], palette: Readonly<Record<string, number>>, ox = 0, oy = 0, outline = true): void {
    const filled = (x: number, y: number): boolean => {
      const ch = rows[y]?.[x];
      return ch !== undefined && ch !== '.';
    };
    const h = rows.length;
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        const ch = rows[y]?.[x];
        if (ch !== undefined && ch !== '.') {
          const c = ch === 'o' ? (palette.o ?? OUTLINE) : palette[ch];
          if (c !== undefined) this.set(ox + x, oy + y, c);
        } else if (outline && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) {
          this.set(ox + x, oy + y, palette.o ?? OUTLINE);
        }
      }
    }
  }

  /** Adds an outline around everything opaque in the buffer. */
  outline(rgb = OUTLINE): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.alpha(x, y) !== 0) continue;
        if (this.alpha(x - 1, y) || this.alpha(x + 1, y) || this.alpha(x, y - 1) || this.alpha(x, y + 1)) add.push(x, y);
      }
    }
    for (let i = 0; i < add.length; i += 2) this.set(add[i]!, add[i + 1]!, rgb);
  }
}
