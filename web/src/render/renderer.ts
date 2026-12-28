import { STRIDE, type Core } from '../core/core';
import { Kind, MAP_H, MAP_W, type Dir } from '../core/ids';
import { buildAtlas, type Atlas, type Sprite, type SpriteSet } from './atlas';
import { Camera } from './camera';
import { BLUE, FLAME, METAL, ORANGE, UI } from './palette';
import { Look, Particles } from './particles';
import { GROUND_FS, GROUND_VS, SPRITE_FS, SPRITE_VS } from './shaders';
import { SHAPES } from './shapes';
import { CHIMNEY, HALL_TILES, IDLE_FRAME, TILE, hasLamp, hasOutput, isFloor, lampAt } from './sprites';

export interface Ghost {
  kind: Kind;
  x: number;
  y: number;
  dir: Dir;
  ok: boolean;
}

export interface Overlay {
  hover: { x: number; y: number } | null;
  selected: { x: number; y: number } | null;
  /** Placement preview; a dragged belt has many. */
  ghosts: readonly Ghost[];
  removing: { x: number; y: number } | null;
}

export type Effect = 'build' | 'remove' | 'invention' | 'patent' | 'sale';

/** Floats per instance: rect 4, uv 4, rotation, mode, three colours. */
const FLOATS = 13;
const MODE_SPRITE = 0;
const MODE_ITEM = 1;
const MODE_ADD = 2;
const MODE_MUL = 3;

/** Below this many CSS px per tile the simplified 8-texel art is used. */
const LO_ZOOM = 20;
/** Belt tread speed; the sim moves items at 1/8 tile per tick on belts, twice that on express belts. */
const BELT_TEXELS_PER_SECOND = 2.5 * TILE;
const MACHINE_FPS = 7;
const SMOKE_PER_SECOND = 2.2;
const DRIVE_RADIUS = 3;

interface Gpu {
  sprite: WebGLProgram;
  ground: WebGLProgram;
  vao: WebGLVertexArrayObject;
  emptyVao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  capacity: number;
  atlas: WebGLTexture;
  map: WebGLTexture;
  uSpriteCam: WebGLUniformLocation | null;
  uSpriteScale: WebGLUniformLocation | null;
  uSpriteAtlas: WebGLUniformLocation | null;
  uGroundAtlas: WebGLUniformLocation | null;
  uGroundMap: WebGLUniformLocation | null;
  uGroundCam: WebGLUniformLocation | null;
  uGroundPpt: WebGLUniformLocation | null;
  uGroundView: WebGLUniformLocation | null;
  uGroundRes: WebGLUniformLocation | null;
  uGroundSheet: WebGLUniformLocation | null;
}

/** A footprint on the map, reused every frame. */
interface Rect {
  x: number;
  y: number;
  size: number;
  /** Still a single tile that a building footprint may widen. */
  pending: boolean;
}

const hash = (n: number): number => {
  let h = Math.imul(n | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Could not create a WebGL shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader did not compile: ${gl.getShaderInfoLog(shader) ?? ''}`);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Shader did not link: ${gl.getProgramInfoLog(program) ?? ''}`);
  }
  return program;
}

function texture(gl: WebGL2RenderingContext, w: number, h: number, data: Uint8Array | Uint8ClampedArray): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return t;
}

export class Renderer {
  readonly camera = new Camera();
  reducedMotion = false;

  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly atlas: Atlas = buildAtlas();
  private gpu: Gpu | null = null;
  private readonly mapData = new Uint8Array(MAP_W * MAP_H * 4);
  private inst = new Float32Array(FLOATS * 8192);
  private n = 0;
  private bld = new Float32Array(STRIDE * 2048);
  private readonly particles = new Particles();
  private lastTime = 0;
  private cssW = -1;
  private cssH = -1;
  private dpr = 0;
  private readonly hoverRect: Rect = { x: 0, y: 0, size: 1, pending: false };
  private readonly selectRect: Rect = { x: 0, y: 0, size: 1, pending: false };
  private readonly removeRect: Rect = { x: 0, y: 0, size: 1, pending: false };
  private selectedDrive = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('Pixembly needs WebGL2 to draw the factory, and this browser has it turned off or does not support it.');
    }
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.gpu = null;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.gpu = this.init();
    });
    this.gpu = this.init();
    this.resize();
  }

  private init(): Gpu | null {
    const gl = this.gl;
    if (gl.isContextLost()) return null;
    const sprite = compile(gl, SPRITE_VS, SPRITE_FS);
    const ground = compile(gl, GROUND_VS, GROUND_FS);
    const vao = gl.createVertexArray();
    const emptyVao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const capacity = this.inst.length;
    gl.bufferData(gl.ARRAY_BUFFER, capacity * 4, gl.DYNAMIC_DRAW);
    const bytes = FLOATS * 4;
    const attr = (loc: number, size: number, offset: number): void => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, bytes, offset * 4);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr(0, 4, 0);
    attr(1, 4, 4);
    attr(2, 2, 8);
    attr(3, 3, 10);
    // Some drivers refuse instanced draws without at least one per-vertex attribute.
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const px = this.atlas.pixels;
    const atlas = texture(gl, px.w, px.h, px.data);
    const map = texture(gl, MAP_W, MAP_H, this.mapData);
    const u = (p: WebGLProgram, name: string): WebGLUniformLocation | null => gl.getUniformLocation(p, name);
    return {
      sprite,
      ground,
      vao,
      emptyVao,
      buffer,
      capacity,
      atlas,
      map,
      uSpriteCam: u(sprite, 'u_cam'),
      uSpriteScale: u(sprite, 'u_scale'),
      uSpriteAtlas: u(sprite, 'u_atlas'),
      uGroundAtlas: u(ground, 'u_atlas'),
      uGroundMap: u(ground, 'u_map'),
      uGroundCam: u(ground, 'u_cam'),
      uGroundPpt: u(ground, 'u_ppt'),
      uGroundView: u(ground, 'u_view'),
      uGroundRes: u(ground, 'u_res'),
      uGroundSheet: u(ground, 'u_sheet'),
    };
  }

  /** `map` as returned by `Core.map()`: deposit+1 in bits 0..7, variant in bits 8..15. */
  setMap(map: Uint32Array): void {
    const d = this.mapData;
    const n = Math.min(map.length, MAP_W * MAP_H);
    for (let i = 0; i < n; i++) {
      const v = map[i]!;
      d[i * 4] = v & 255;
      d[i * 4 + 1] = (v >>> 8) & 255;
    }
    const gpu = this.gpu;
    if (!gpu) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, gpu.map);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAP_W, MAP_H, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.camera.width = w;
    this.camera.height = h;
  }

  effect(name: Effect, x: number, y: number): void {
    if (this.reducedMotion) return;
    const p = this.particles;
    const t = this.lastTime;
    const cx = x + 0.5;
    const cy = y + 0.5;
    const r = Math.random;
    switch (name) {
      case 'build':
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const c = i % 3 === 0 ? ORANGE.light : i % 3 === 1 ? METAL.shine : BLUE.light;
          p.spawn(Look.spark, cx + Math.cos(a) * 0.45, cy + Math.sin(a) * 0.45, Math.cos(a) * (1 + r()), Math.sin(a) * (1 + r()) - 0.5, 3, t, 0.35 + r() * 0.2, 1 + (i % 2), c);
        }
        for (let i = 0; i < 3; i++) p.spawn(Look.smoke, cx + (r() - 0.5) * 0.8, cy + 0.3, (r() - 0.5) * 0.4, -0.3, 0, t, 0.6, 0, 0);
        break;
      case 'remove':
        for (let i = 0; i < 14; i++) {
          const c = i % 2 === 0 ? METAL.main : METAL.dark;
          p.spawn(Look.spark, cx + (r() - 0.5) * 0.8, cy + (r() - 0.5) * 0.8, (r() - 0.5) * 2.4, -1.2 - r() * 1.5, 7, t, 0.5 + r() * 0.2, 1 + (i % 2), c);
        }
        for (let i = 0; i < 4; i++) p.spawn(Look.smoke, cx + (r() - 0.5) * 0.8, cy + (r() - 0.5) * 0.6, (r() - 0.5) * 0.5, -0.4, 0, t, 0.7, 0, 0);
        break;
      case 'invention':
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * Math.PI * 2;
          const s = 1.4 + r() * 1.6;
          const c = i % 2 === 0 ? FLAME.core : BLUE.light;
          p.spawn(i % 3 === 0 ? Look.star : Look.spark, cx, cy, Math.cos(a) * s, Math.sin(a) * s - 1, 2.5, t, 0.9 + r() * 0.5, 2, c);
        }
        break;
      case 'patent':
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          p.spawn(Look.star, cx + Math.cos(a) * 0.6, cy + Math.sin(a) * 0.6, Math.cos(a) * 0.4, -1.4 - r() * 0.4, 1.2, t, 1.1, 1, i % 2 === 0 ? FLAME.core : ORANGE.light);
        }
        break;
      case 'sale':
        for (let i = 0; i < 5; i++) {
          p.spawn(Look.coin, cx + (r() - 0.5) * 0.7, cy - 0.2, (r() - 0.5) * 0.6, -1.8 - r() * 0.6, 2.4, t + i * 0.06, 0.9, 1, 0xffffff);
        }
        break;
    }
  }

  private push(cx: number, cy: number, w: number, h: number, s: Sprite, rot: number, mode: number, c0: number, c1: number, c2: number): void {
    if ((this.n + 1) * FLOATS > this.inst.length) {
      const grown = new Float32Array(this.inst.length * 2);
      grown.set(this.inst);
      this.inst = grown;
    }
    const a = this.inst;
    const o = this.n * FLOATS;
    a[o] = cx;
    a[o + 1] = cy;
    a[o + 2] = w;
    a[o + 3] = h;
    a[o + 4] = s.x;
    a[o + 5] = s.y;
    a[o + 6] = s.w;
    a[o + 7] = s.h;
    a[o + 8] = rot;
    a[o + 9] = mode;
    a[o + 10] = c0;
    a[o + 11] = c1;
    a[o + 12] = c2;
    this.n++;
  }

  /** A plain sprite at its natural texel size for `set`, centred on (cx, cy). */
  private sprite(set: SpriteSet, s: Sprite, cx: number, cy: number, rot: number, tint = 0, amount = 0, alpha = 1): void {
    this.push(cx, cy, s.w / set.res, s.h / set.res, s, rot, MODE_SPRITE, tint, amount, alpha);
  }

  private box(x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    this.push(x + w / 2, y + h / 2, w, h, this.atlas.white, 0, MODE_MUL, color, 0, alpha);
  }

  private corners(r: Rect, color: number, out: number, alpha: number): void {
    const c = this.atlas.corner;
    const s = c.w / TILE;
    const h = s / 2;
    const x0 = r.x - out + h;
    const y0 = r.y - out + h;
    const x1 = r.x + r.size + out - h;
    const y1 = r.y + r.size + out - h;
    this.push(x0, y0, s, s, c, 0, MODE_MUL, color, 0, alpha);
    this.push(x1, y0, s, s, c, 1, MODE_MUL, color, 0, alpha);
    this.push(x1, y1, s, s, c, 2, MODE_MUL, color, 0, alpha);
    this.push(x0, y1, s, s, c, 3, MODE_MUL, color, 0, alpha);
  }

  private radius(x: number, y: number, size: number, time: number): void {
    const x0 = x - DRIVE_RADIUS;
    const y0 = y - DRIVE_RADIUS;
    const side = size + DRIVE_RADIUS * 2;
    const pulse = this.reducedMotion ? 0 : Math.sin(time * 3) * 0.04;
    const t = 1.5 / this.camera.zoom;
    this.box(x0, y0, side, side, UI.radius, 0.12 + pulse);
    this.box(x0, y0, side, t, UI.radius, 0.8);
    this.box(x0, y0 + side - t, side, t, UI.radius, 0.8);
    this.box(x0, y0 + t, t, side - 2 * t, UI.radius, 0.8);
    this.box(x0 + side - t, y0 + t, t, side - 2 * t, UI.radius, 0.8);
  }

  private beltFrame(express: boolean, time: number): number {
    return Math.floor(time * BELT_TEXELS_PER_SECOND * (express ? 2 : 1)) & 7;
  }

  /** Floor art of a building kind (belt layer), facing north. */
  private floorSprite(set: SpriteSet, kind: number, shape: number, time: number): Sprite {
    if (kind === Kind.splitter || kind === Kind.sorter) return set.floor[kind]![this.beltFrame(false, time)]!;
    const express = kind === Kind.express;
    const curve = kind === Kind.tunnel ? 0 : shape >= 0 && shape <= 2 ? shape : 0;
    return set.belt[express ? 1 : 0]![curve]![this.beltFrame(express, time)]!;
  }

  private static cover(r: Rect, x: number, y: number, size: number): void {
    if (!r.pending || r.x < x || r.y < y || r.x >= x + size || r.y >= y + size) return;
    r.x = x;
    r.y = y;
    r.size = size;
    r.pending = false;
  }

  private static aim(r: Rect, p: { x: number; y: number } | null): void {
    r.pending = p !== null;
    r.size = 1;
    if (p) {
      r.x = Math.floor(p.x);
      r.y = Math.floor(p.y);
    }
  }

  draw(core: Core, alpha: number, time: number, overlay: Overlay): void {
    if (this.canvas.clientWidth !== this.cssW || this.canvas.clientHeight !== this.cssH || (window.devicePixelRatio || 1) !== this.dpr) {
      this.resize();
    }
    const prevTime = this.lastTime;
    this.lastTime = time;
    const gpu = this.gpu;
    if (!gpu) return;
    const gl = this.gl;
    const cam = this.camera;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ppt = cam.zoom * this.dpr;
    // Whole device pixels while panning: nothing crawls by fractions of a pixel.
    const camX = (Math.round(cam.x * ppt - W / 2) + W / 2) / ppt;
    const camY = (Math.round(cam.y * ppt - H / 2) + H / 2) / ppt;
    const lo = cam.zoom < LO_ZOOM;
    const set = lo ? this.atlas.lo : this.atlas.hi;
    const motion = !this.reducedMotion;

    const halfW = W / 2 / ppt;
    const halfH = H / 2 / ppt;
    const x0 = Math.max(0, Math.floor(camX - halfW) - 1);
    const y0 = Math.max(0, Math.floor(camY - halfH) - 1);
    const x1 = Math.min(MAP_W - 1, Math.ceil(camX + halfW) + 1);
    const y1 = Math.min(MAP_H - 1, Math.ceil(camY + halfH) + 1);

    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.atlas);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpu.map);

    gl.disable(gl.BLEND);
    gl.useProgram(gpu.ground);
    gl.uniform1i(gpu.uGroundAtlas, 0);
    gl.uniform1i(gpu.uGroundMap, 1);
    gl.uniform2f(gpu.uGroundCam, camX, camY);
    gl.uniform1f(gpu.uGroundPpt, ppt);
    gl.uniform2f(gpu.uGroundView, W, H);
    gl.uniform1i(gpu.uGroundRes, set.res);
    gl.uniform2i(gpu.uGroundSheet, set.ground.x, set.ground.y);
    gl.bindVertexArray(gpu.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.n = 0;
    Renderer.aim(this.hoverRect, overlay.hover);
    Renderer.aim(this.selectRect, overlay.selected);
    Renderer.aim(this.removeRect, overlay.removing);
    this.selectedDrive = false;
    const sel = overlay.selected;
    const rem = overlay.removing;

    // Buildings are copied out: the view dies at the next call into the core.
    const view = core.buildings(Math.max(0, x0 - (HALL_TILES - 1)), Math.max(0, y0 - (HALL_TILES - 1)), x1, y1);
    if (view.length > this.bld.length) this.bld = new Float32Array(view.length * 2);
    const b = this.bld;
    b.set(view);
    const count = view.length / STRIDE;

    // Floor layer: boosted glows, belts, splitters, sorters, tunnel belts.
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      const kind = b[o + 2]!;
      const status = b[o + 5]! | 0;
      const size = kind === Kind.hall ? HALL_TILES : 1;
      const bx = b[o]!;
      const by = b[o + 1]!;
      if (status & 256) {
        const glow = motion ? 0.55 + Math.sin(time * 4 + b[o + 7]!) * 0.2 : 0.6;
        this.push(bx + size / 2, by + size / 2, size * 1.8, size * 1.8, this.atlas.glow, 0, MODE_ADD, ORANGE.light, 0, glow);
      }
      if (!isFloor(kind)) continue;
      const removing = rem !== null && Math.floor(rem.x) === bx && Math.floor(rem.y) === by;
      this.sprite(set, this.floorSprite(set, kind, b[o + 4]!, time), bx + 0.5, by + 0.5, b[o + 3]!, UI.remove, removing ? 0.55 : 0);
    }

    // Items ride above the floor and slip under machines.
    const items = core.items(x0, y0, x1 + 1, y1 + 1, alpha);
    const nItems = items.length / STRIDE;
    for (let i = 0; i < nItems; i++) {
      const o = i * STRIDE;
      const shape = items[o + 2]!;
      const s = lo ? set.item[0]! : set.item[shape >= 0 && shape < SHAPES.length ? shape : 0]!;
      const size = s.w / set.res;
      this.push(items[o]!, items[o + 1]!, size, size, s, 0, MODE_ITEM, items[o + 3]!, items[o + 4]!, items[o + 5]!);
    }

    // Machines, tunnel mouths, arrows, lamps, smoke.
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      const bx = b[o]!;
      const by = b[o + 1]!;
      const kind = b[o + 2]!;
      const dir = b[o + 3]!;
      const shape = b[o + 4]!;
      const status = b[o + 5]! | 0;
      const id = b[o + 7]!;
      const size = kind === Kind.hall ? HALL_TILES : 1;
      Renderer.cover(this.hoverRect, bx, by, size);
      Renderer.cover(this.selectRect, bx, by, size);
      Renderer.cover(this.removeRect, bx, by, size);
      if (sel && kind === Kind.drive && Math.floor(sel.x) === bx && Math.floor(sel.y) === by) this.selectedDrive = true;
      const removing = rem !== null && rem.x >= bx && rem.y >= by && rem.x < bx + size && rem.y < by + size;
      const tint = removing ? 0.55 : 0;
      if (kind === Kind.tunnel) {
        this.sprite(set, set.portal[shape === 1 ? 1 : 0]!, bx + 0.5, by + 0.5, dir, UI.remove, tint);
        continue;
      }
      if (isFloor(kind)) continue;
      const frames = set.machine[kind];
      if (!frames) continue;
      const state = status & 255;
      const active = state === 1;
      const frame = active ? Math.floor(time * MACHINE_FPS + hash(id) * 4) & 3 : IDLE_FRAME;
      this.sprite(set, frames[frame]!, bx + size / 2, by + size / 2, 0, UI.remove, tint);
      if (hasOutput(kind)) this.sprite(set, set.arrow, bx + 0.5, by + 0.5, dir);
      if (hasLamp(kind)) {
        const blink = motion && (state === 2 || state === 3) && Math.floor(time * 2.5) % 2 === 1;
        const lamp = this.atlas.lamp[blink ? 0 : Math.min(state, 3)]!;
        if (lo) {
          const s = 3 / 8;
          this.push(bx + size - 0.25, by + 0.25, s, s, lamp, 0, MODE_SPRITE, 0, 0, 1);
        } else {
          const at = lampAt(kind);
          this.push(bx + (at[0] + 2) / TILE, by + (at[1] + 2) / TILE, 4 / TILE, 4 / TILE, lamp, 0, MODE_SPRITE, 0, 0, 1);
        }
      }
      if (motion && active && (kind === Kind.furnace || kind === Kind.drive)) {
        const phase = hash(id + 7);
        if (Math.floor(time * SMOKE_PER_SECOND + phase) > Math.floor(prevTime * SMOKE_PER_SECOND + phase) && time - prevTime < 0.5) {
          const r = Math.random();
          this.particles.spawn(Look.smoke, bx + CHIMNEY.x, by + CHIMNEY.y, 0.12 + r * 0.12, -0.55 - r * 0.2, 0.12, time, 2 + r * 0.6, 0, 0);
        }
      }
    }

    this.drawParticles(time, true);

    // Overlay.
    for (const g of overlay.ghosts) {
      if (g.kind === Kind.drive) this.radius(g.x, g.y, 1, time);
    }
    if (this.selectedDrive && sel) this.radius(Math.floor(sel.x), Math.floor(sel.y), 1, time);
    for (const g of overlay.ghosts) {
      const size = g.kind === Kind.hall ? HALL_TILES : 1;
      const color = g.ok ? UI.ok : UI.bad;
      const cx = g.x + size / 2;
      const cy = g.y + size / 2;
      if (isFloor(g.kind)) {
        this.sprite(set, this.floorSprite(set, g.kind, 0, 0), cx, cy, g.dir, color, 0.45, 0.7);
        if (g.kind === Kind.tunnel) this.sprite(set, set.portal[0]!, cx, cy, g.dir, color, 0.45, 0.7);
      } else {
        const frames = set.machine[g.kind];
        if (frames) this.sprite(set, frames[0]!, cx, cy, 0, color, 0.45, 0.7);
      }
      if (g.kind !== Kind.depot && g.kind !== Kind.hall && g.kind !== Kind.drive && g.kind !== Kind.rail) {
        this.sprite(set, set.arrow, g.x + 0.5, g.y + 0.5, g.dir, g.ok ? 0 : UI.bad, g.ok ? 0 : 0.5, 0.95);
      }
    }
    if (overlay.removing) this.corners(this.removeRect, UI.remove, 0, 1);
    if (overlay.hover && (!sel || this.hoverRect.x !== this.selectRect.x || this.hoverRect.y !== this.selectRect.y)) {
      this.corners(this.hoverRect, UI.hover, 0, 0.85);
    }
    if (sel) {
      const out = motion ? ((1 + Math.sin(time * 5)) * 1.5) / TILE : 1 / TILE;
      this.corners(this.selectRect, UI.select, out, 1);
    }

    this.drawParticles(time, false);

    if (this.n === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
    if (this.inst.length > gpu.capacity) {
      gpu.capacity = this.inst.length;
      gl.bufferData(gl.ARRAY_BUFFER, gpu.capacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.n * FLOATS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(gpu.sprite);
    gl.uniform1i(gpu.uSpriteAtlas, 0);
    gl.uniform2f(gpu.uSpriteCam, camX, camY);
    gl.uniform2f(gpu.uSpriteScale, (2 * ppt) / W, (-2 * ppt) / H);
    gl.bindVertexArray(gpu.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    gl.bindVertexArray(null);
  }

  /** Smoke goes under the overlay, bursts above it. */
  private drawParticles(time: number, smoke: boolean): void {
    if (this.reducedMotion) return;
    const p = this.particles;
    const a = this.atlas;
    for (let i = 0; i < p.cap; i++) {
      const life = p.life[i]!;
      const age = time - p.born[i]!;
      if (age < 0 || age >= life) continue;
      const look = p.look[i]!;
      if ((look === Look.smoke) !== smoke) continue;
      const k = age / life;
      const x = p.x[i]! + p.vx[i]! * age;
      const y = p.y[i]! + p.vy[i]! * age + 0.5 * p.gravity[i]! * age * age;
      if (look === Look.smoke) {
        const s = a.puffs[Math.min(2, Math.floor(k * 3))]!;
        const size = s.w / TILE;
        this.push(x, y, size, size, s, 0, MODE_SPRITE, 0, 0, 0.8 * (1 - k));
      } else if (look === Look.spark) {
        const size = p.size[i]! / TILE;
        this.push(x, y, size, size, a.white, 0, MODE_MUL, p.color[i]!, 0, k < 0.7 ? 1 : (1 - k) / 0.3);
      } else {
        const s = look === Look.star ? a.star : a.coin;
        const size = (s.w / TILE) * p.size[i]!;
        this.push(x, y, size, size, s, 0, MODE_MUL, p.color[i]!, 0, k < 0.6 ? 1 : (1 - k) / 0.4);
      }
    }
  }
}
