import { Kind, MAP_W, type Dir, type Kind as KindT } from '../core/ids';
import type { Ghost, Overlay } from '../render';
import { extendTrail, type Tile } from './belt';
import type { PathPlan } from './flow';
import type { Session } from './session';
import { sizeOf } from './slots';
import { DRAWERS, store } from './store';
import type { UndoAction } from './undo';

type Mode =
  | 'none'
  | 'pan'
  /** Left press without a tool: a click inspects, a drag pans. */
  | 'select'
  | 'path'
  | 'paint'
  | 'remove'
  /** Touch press: tap acts, long press removes, a drag pans (or lays a path with a belt tool). */
  | 'touch'
  | 'pinch';

interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

const DRAG_PX = 5;
const TOUCH_SLOP_PX = 10;
const LONG_PRESS_MS = 500;
const KEY_PAN_PX_PER_S = 720;

const PAN_KEYS: Record<string, [number, number]> = {
  w: [0, -1],
  arrowup: [0, -1],
  s: [0, 1],
  arrowdown: [0, 1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
};

const NOT_TEXT: Record<string, true> = { checkbox: true, radio: true, range: true, button: true, submit: true, reset: true, color: true, file: true };

/**
 * The way the tool hint names: the ghost under the pointer (the end of a dragged line, or the one ghost). Nothing
 * once a finger has lifted: the tile it was on holds what was just built, not what comes next.
 */
export function hintFacing(ghosts: readonly Ghost[], hover: Tile | null, tool: KindT | null, lifted: boolean): Dir | null {
  if (lifted || !hover) return null;
  return ghosts.find((g) => g.x === hover.x && g.y === hover.y && g.kind === tool)?.dir ?? null;
}

/** A field that takes typed text: shortcuts stay out of it. Checkboxes and sliders do not count. */
function typing(t: EventTarget | null): t is HTMLElement {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLInputElement) return !NOT_TEXT[t.type];
  return t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

/** Pointer, wheel, gesture and keyboard handling for the factory view. */
export class Input {
  private mode: Mode = 'none';
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private start = { x: 0, y: 0 };
  private lastPos = { x: 0, y: 0 };
  private moved = false;
  private trail: Tile[] = [];
  private lastTile: Tile | null = null;
  private group: UndoAction[] = [];
  private longPress = 0;
  private pinchDist = 0;
  private pinchMid = { x: 0, y: 0 };
  private gestureScale = 1;
  private readonly held = new Set<string>();
  private spaceDown = false;
  private spaceUsed = false;
  private xDown = false;
  private ghosts: Ghost[] = [];
  /** The last pointer was a finger. */
  private touch = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly session: Session,
  ) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.prevent);
    canvas.addEventListener('gesturestart', this.onGestureStart as EventListener);
    canvas.addEventListener('gesturechange', this.onGestureChange as EventListener);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onCancel);
    c.removeEventListener('pointerleave', this.onLeave);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('contextmenu', this.prevent);
    c.removeEventListener('gesturestart', this.onGestureStart as EventListener);
    c.removeEventListener('gesturechange', this.onGestureChange as EventListener);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.clearTimeout(this.longPress);
  }

  // ── Per frame ────────────────────────────────────────────────────────

  update(dt: number): void {
    const cam = this.session.renderer?.camera;
    if (!cam || this.held.size === 0) return;
    let vx = 0;
    let vy = 0;
    for (const k of this.held) {
      const v = PAN_KEYS[k];
      if (v) {
        vx += v[0];
        vy += v[1];
      }
    }
    if (vx === 0 && vy === 0) return;
    const step = (KEY_PAN_PX_PER_S * dt) / cam.zoom;
    cam.x += vx * step;
    cam.y += vy * step;
    cam.clamp();
    this.hoverAt(this.lastPos);
  }

  overlay(): Overlay {
    const s = store.getState();
    const removing = this.mode === 'remove' || this.xDown ? (this.lastTile ?? s.hover) : null;
    return {
      hover: s.hover ? { x: s.hover.x, y: s.hover.y } : null,
      selected: s.selected,
      ghosts: this.ghosts,
      removing: removing ? { x: removing.x, y: removing.y } : null,
    };
  }

  /** Tool, direction or money changed: rebuild the placement preview. */
  refresh(): void {
    this.updateGhosts();
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private tileAt(p: { x: number; y: number }): Tile | null {
    const cam = this.session.renderer?.camera;
    if (!cam) return null;
    const t = cam.screenToTile(p.x, p.y);
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    return x >= 0 && y >= 0 && x < MAP_W && y < MAP_W ? { x, y } : null;
  }

  /** Where a building of `kind` goes when the cursor is on `t`: big buildings centre on it. */
  private anchor(kind: KindT, t: Tile): Tile {
    const off = Math.floor(sizeOf(kind) / 2);
    return { x: t.x - off, y: t.y - off };
  }

  private hoverAt(p: { x: number; y: number }): Tile | null {
    const t = this.tileAt(p);
    const before = store.getState().hover;
    this.session.hover(t);
    if (!before || !t || before.x !== t.x || before.y !== t.y) this.updateGhosts();
    return t;
  }

  private updateGhosts(): void {
    this.ghosts = this.makeGhosts();
    const s = store.getState();
    const facing = hintFacing(this.ghosts, s.hover, s.tool, this.touch && this.mode === 'none');
    if (s.facing !== facing) store.setState({ facing });
  }

  private makeGhosts(): Ghost[] {
    const s = store.getState();
    const tool = s.tool;
    if (tool === null || this.session.visiting) return [];
    if (this.mode === 'path' && this.trail.length > 0) return this.pathGhosts(tool, this.session.planPath(tool, this.trail));
    if (!s.hover || this.mode === 'pan' || this.mode === 'pinch') return [];
    if (this.session.isPathTool()) return this.pathGhosts(tool, this.session.planPath(tool, [s.hover]));
    const a = this.anchor(tool, s.hover);
    const dir = this.session.placeDir(tool, a.x, a.y);
    return [{ kind: tool, x: a.x, y: a.y, dir, ok: this.session.check(tool, a.x, a.y, dir) }];
  }

  /** The belts of `plan`, and the extractor it turns as it will face. */
  private pathGhosts(tool: KindT, plan: PathPlan): Ghost[] {
    const ghosts: Ghost[] = plan.steps.map((p) => {
      const there = this.session.buildingAt(p.x, p.y);
      const ok = there ? there.kind === tool : this.session.check(tool, p.x, p.y, p.dir);
      return { kind: tool, x: p.x, y: p.y, dir: p.dir, ok };
    });
    const t = plan.turn;
    if (t && ghosts[0]?.ok) ghosts.push({ kind: Kind.extractor, x: t.x, y: t.y, dir: t.to, ok: true });
    return ghosts;
  }

  private pan(dx: number, dy: number): void {
    const cam = this.session.renderer?.camera;
    if (!cam) return;
    cam.x -= dx / cam.zoom;
    cam.y -= dy / cam.zoom;
    cam.clamp();
  }

  private placeAt(t: Tile): void {
    const s = store.getState();
    if (s.tool === null) return;
    // A touch tap with a belt tool lays a one-tile path, so it can turn the extractor beside it.
    if (this.session.isPathTool()) return this.session.placePath(s.tool, this.session.planPath(s.tool, [t]));
    const a = this.anchor(s.tool, t);
    this.session.place(s.tool, a.x, a.y, this.session.placeDir(s.tool, a.x, a.y), this.group, this.mode === 'paint' && this.lastTile !== null);
  }

  private finishGroup(): void {
    if (this.group.length) this.session.pushUndo(this.group);
    this.group = [];
  }

  private cancelAction(): void {
    window.clearTimeout(this.longPress);
    this.finishGroup();
    this.trail = [];
    this.mode = 'none';
    this.lastTile = null;
    this.updateGhosts();
  }

  private blocked(): boolean {
    const s = store.getState();
    return s.screen !== 'game' || s.victory || (s.panel !== null && !DRAWERS.includes(s.panel));
  }

  // ── Pointer ──────────────────────────────────────────────────────────

  private prevent = (e: Event): void => e.preventDefault();

  private onDown = (e: PointerEvent): void => {
    this.session.gesture();
    this.touch = e.pointerType === 'touch';
    if (this.blocked()) return;
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    this.session.pointer = { x: e.clientX, y: e.clientY };

    if (this.pointers.size === 2) {
      this.cancelAction();
      this.mode = 'pinch';
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return;
    }
    if (this.pointers.size > 2) return;

    this.start = p;
    this.lastPos = p;
    this.moved = false;
    const tile = this.hoverAt(p);
    const tool = store.getState().tool;
    const visiting = this.session.visiting;

    if (e.pointerType === 'touch') {
      this.mode = 'touch';
      this.trail = tool !== null && this.session.isPathTool() && tile ? [tile] : [];
      window.clearTimeout(this.longPress);
      this.longPress = window.setTimeout(() => {
        if (this.mode !== 'touch' || this.moved || !tile || visiting) return;
        this.trail = [];
        this.mode = 'none';
        const group: UndoAction[] = [];
        this.session.removeAt(tile.x, tile.y, group);
        this.session.pushUndo(group);
        this.updateGhosts();
      }, LONG_PRESS_MS);
      return;
    }

    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.mode = 'pan';
      this.spaceUsed = true;
      e.preventDefault();
      return;
    }
    if (e.button === 2 || (e.button === 0 && this.xDown)) {
      if (visiting) return;
      this.mode = 'remove';
      this.lastTile = tile;
      if (tile) this.session.removeAt(tile.x, tile.y, this.group);
      return;
    }
    if (e.button !== 0) return;
    if (tool === null || visiting) {
      this.mode = 'select';
      return;
    }
    if (!tile) return;
    if (this.session.isPathTool()) {
      this.beginPath(tile);
      return;
    }
    this.mode = 'paint';
    this.lastTile = null;
    this.placeAt(tile);
    this.lastTile = tile;
  };

  private beginPath(tile: Tile): void {
    this.mode = 'path';
    this.trail = [tile];
    this.updateGhosts();
  }

  private onMove = (e: PointerEvent): void => {
    const p = this.local(e);
    this.touch = e.pointerType === 'touch';
    this.session.pointer = { x: e.clientX, y: e.clientY };
    const prev = this.pointers.get(e.pointerId);
    if (prev) this.pointers.set(e.pointerId, p);

    if (this.mode === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.pan(mid.x - this.pinchMid.x, mid.y - this.pinchMid.y);
      if (this.pinchDist > 0) this.session.renderer?.camera.zoomAt(mid.x, mid.y, dist / this.pinchDist);
      this.pinchDist = dist;
      this.pinchMid = mid;
      return;
    }

    const dx = p.x - this.lastPos.x;
    const dy = p.y - this.lastPos.y;
    this.lastPos = p;
    const far = Math.hypot(p.x - this.start.x, p.y - this.start.y);

    if (this.mode === 'none' && this.spaceDown && e.pointerType === 'mouse') {
      this.spaceUsed = true;
      this.pan(dx, dy);
      return;
    }

    if (this.mode === 'select' && far > DRAG_PX) this.mode = 'pan';
    if (this.mode === 'touch' && far > TOUCH_SLOP_PX) {
      this.moved = true;
      window.clearTimeout(this.longPress);
      this.mode = this.trail.length > 0 ? 'path' : 'pan';
    }
    if (this.mode === 'pan') {
      this.pan(dx, dy);
      return;
    }

    const tile = this.hoverAt(p);
    if (!tile) return;
    const same = this.lastTile && this.lastTile.x === tile.x && this.lastTile.y === tile.y;
    switch (this.mode) {
      case 'path':
        this.trail = extendTrail(this.trail, tile);
        this.updateGhosts();
        break;
      case 'paint':
        if (!same) {
          this.placeAt(tile);
          this.lastTile = tile;
        }
        break;
      case 'remove':
        if (!same) {
          this.session.removeAt(tile.x, tile.y, this.group, true);
          this.lastTile = tile;
        }
        break;
      case 'none':
        if (this.xDown && !same) {
          this.session.removeAt(tile.x, tile.y, this.group, true);
          this.lastTile = tile;
        }
        break;
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.mode === 'pinch') {
      if (this.pointers.size === 0) this.mode = 'none';
      return;
    }
    window.clearTimeout(this.longPress);
    const tile = this.tileAt(this.local(e));
    const s = store.getState();
    switch (this.mode) {
      case 'path':
        if (s.tool !== null && this.trail.length > 0) this.session.placePath(s.tool, this.session.planPath(s.tool, this.trail));
        this.trail = [];
        break;
      case 'select':
        this.session.select(tile);
        break;
      case 'touch':
        if (!this.moved && tile) {
          if (s.tool !== null && !this.session.visiting) {
            this.mode = 'paint';
            this.lastTile = null;
            this.placeAt(tile);
          } else {
            this.session.select(tile);
          }
        }
        break;
      case 'paint':
      case 'remove':
        break;
      default:
        break;
    }
    this.finishGroup();
    this.mode = 'none';
    this.trail = [];
    this.lastTile = null;
    this.updateGhosts();
  };

  private onCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.cancelAction();
  };

  private onLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && this.mode === 'none') {
      this.session.hover(null);
      this.updateGhosts();
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const cam = this.session.renderer?.camera;
    if (!cam || this.blocked()) return;
    const p = this.local(e);
    const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * lines;
    const dy = e.deltaY * lines;
    // Pinch arrives as ctrl+wheel; a mouse wheel moves in whole notches; anything else is a two-finger pan.
    const notch = e.deltaMode !== 0 || (dx === 0 && Number.isInteger(dy) && Math.abs(dy) >= 40);
    if (e.ctrlKey || notch) {
      cam.zoomAt(p.x, p.y, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    } else {
      this.pan(-dx, -dy);
    }
    this.hoverAt(p);
  };

  private onGestureStart = (e: GestureEvent): void => {
    e.preventDefault();
    this.gestureScale = 1;
  };

  private onGestureChange = (e: GestureEvent): void => {
    e.preventDefault();
    const cam = this.session.renderer?.camera;
    if (!cam) return;
    const p = this.local(e);
    cam.zoomAt(p.x, p.y, e.scale / this.gestureScale);
    this.gestureScale = e.scale;
  };

  // ── Keyboard ─────────────────────────────────────────────────────────

  private onKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    if (typing(e.target)) {
      // Esc leaves the field and goes on to close the panel; every other key belongs to the field.
      if (key !== 'escape') return;
      e.target.blur();
    }
    const s = store.getState();
    if (s.screen !== 'game') return;
    const session = this.session;

    if (key === 'escape') {
      e.preventDefault();
      if (this.mode === 'path' || this.mode === 'paint' || this.mode === 'remove') return this.cancelAction();
      return session.escape();
    }
    if ((e.metaKey || e.ctrlKey) && key === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (!this.blocked()) session.undo();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (key === 'f1' || key === '?') {
      e.preventDefault();
      return session.togglePanel('help');
    }
    if (this.blocked()) return;
    session.gesture();

    if (PAN_KEYS[key]) {
      // Lists and sliders inside panels keep their own arrow keys.
      if (key.startsWith('arrow') && e.target instanceof HTMLElement && e.target.closest('.panel-body, [role="listbox"]')) return;
      e.preventDefault();
      this.held.add(key);
      return;
    }
    if (e.repeat && key !== ' ') return;

    const digit = /^digit([1-8])$/.exec(e.code.toLowerCase());
    if (digit) return session.pressSlot(Number(digit[1]) - 1);

    switch (key) {
      case 'r':
        return session.rotateTool(e.shiftKey);
      case 'x': {
        if (this.xDown) return;
        this.xDown = true;
        const h = s.hover;
        this.lastTile = h ? { x: h.x, y: h.y } : null;
        if (h) session.removeAt(h.x, h.y, this.group);
        return;
      }
      case 'q':
        return session.pick();
      // Panel keys are never typed: the panel may move focus before the character would land.
      case 'p':
        e.preventDefault();
        return session.togglePanel('patents');
      case 'c':
        e.preventDefault();
        return session.togglePanel('contracts');
      case 'e':
        e.preventDefault();
        return session.togglePanel('exhibition');
      case 'n':
        e.preventDefault();
        return session.togglePanel('notebook');
      case '/': {
        const search = document.querySelector<HTMLInputElement>('.drawer input[type="search"], .inspector input[type="search"]');
        if (!search) return;
        e.preventDefault();
        search.focus();
        return;
      }
      case ',':
        return session.slower();
      case '.':
        return session.faster();
      case ' ':
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (!e.repeat) {
          this.spaceDown = true;
          this.spaceUsed = false;
        }
        return;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    this.held.delete(key);
    if (key === 'x' && this.xDown) {
      this.xDown = false;
      this.finishGroup();
      this.lastTile = null;
    }
    if (key === ' ' && this.spaceDown) {
      this.spaceDown = false;
      if (!this.spaceUsed && !typing(e.target)) this.session.togglePause();
    }
  };

  private onBlur = (): void => {
    this.held.clear();
    this.spaceDown = false;
    if (this.xDown) {
      this.xDown = false;
      this.finishGroup();
    }
  };
}
