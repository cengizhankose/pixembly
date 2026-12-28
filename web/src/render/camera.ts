import { MAP_H, MAP_W } from '../core/ids';

export const MIN_ZOOM = 12;
export const MAX_ZOOM = 96;

/** Screen coordinates are CSS pixels relative to the canvas' top-left corner. */
export class Camera {
  /** World tile at the screen centre. */
  x = MAP_W / 2;
  y = MAP_H / 2;
  /** CSS px per tile. */
  zoom = 48;
  /** Viewport in CSS px, kept current by the renderer. */
  width: number;
  height: number;

  constructor(width = 0, height = 0) {
    this.width = width;
    this.height = height;
  }

  screenToTile(px: number, py: number): { x: number; y: number } {
    return { x: this.x + (px - this.width / 2) / this.zoom, y: this.y + (py - this.height / 2) / this.zoom };
  }

  tileToScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.x) * this.zoom + this.width / 2, y: (y - this.y) * this.zoom + this.height / 2 };
  }

  /** Multiplies the zoom by `factor`, keeping the tile under (px, py) under it. */
  zoomAt(px: number, py: number, factor: number): void {
    const ax = this.x + (px - this.width / 2) / this.zoom;
    const ay = this.y + (py - this.height / 2) / this.zoom;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    this.x = ax - (px - this.width / 2) / this.zoom;
    this.y = ay - (py - this.height / 2) / this.zoom;
  }

  /** Keeps the zoom in range and the screen centre on the map. */
  clamp(): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom));
    this.x = Math.min(MAP_W, Math.max(0, this.x));
    this.y = Math.min(MAP_H, Math.max(0, this.y));
  }
}
