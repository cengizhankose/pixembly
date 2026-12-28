/** What a particle looks like: chimney smoke grows through the puff sprites, the rest keep one sprite. */
export const Look = { smoke: 0, spark: 1, star: 2, coin: 3 } as const;
export type Look = (typeof Look)[keyof typeof Look];

const CAP = 2048;

/**
 * Fixed-size ring of particles with ballistic motion computed from the spawn time, so nothing is
 * updated per frame and nothing is allocated after start-up. When full, the oldest is overwritten.
 */
export class Particles {
  readonly x = new Float32Array(CAP);
  readonly y = new Float32Array(CAP);
  readonly vx = new Float32Array(CAP);
  readonly vy = new Float32Array(CAP);
  readonly gravity = new Float32Array(CAP);
  readonly born = new Float64Array(CAP);
  readonly life = new Float32Array(CAP);
  readonly size = new Float32Array(CAP);
  readonly look = new Uint8Array(CAP);
  readonly color = new Uint32Array(CAP);
  private next = 0;
  readonly cap = CAP;

  spawn(
    look: Look,
    x: number,
    y: number,
    vx: number,
    vy: number,
    gravity: number,
    born: number,
    life: number,
    size: number,
    color: number,
  ): void {
    const i = this.next;
    this.next = (i + 1) % CAP;
    this.look[i] = look;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.gravity[i] = gravity;
    this.born[i] = born;
    this.life[i] = life;
    this.size[i] = size;
    this.color[i] = color;
  }

  clear(): void {
    this.life.fill(0);
  }
}
