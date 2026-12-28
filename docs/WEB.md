# Web seams

Companion to `CONTRACT.md`. TypeScript strict, no `any`, no game engine. In-game text is English.

## Item shapes (index = `Item.shape`)

0 ore, 1 chunk, 2 log, 3 fiber, 4 ingot, 5 plate, 6 rod, 7 pipe, 8 screw, 9 coil, 10 gear, 11 brick,
12 wall, 13 plank, 14 cloth, 15 device, 16 tank, 17 crate, 18 powder, 19 pane, 20 bottle, 21 block,
22 engine, 23 vehicle, 24 frame, 25 instrument, 26 garment, 27 wheel, 28 lamp, 29 clock, 30 slag, 31 boat.

## `web/src/render/` (renderer)

```ts
export class Camera {
  x: number; y: number;            // world tile at the screen centre
  zoom: number;                    // CSS px per tile; clamp 12..96, start 48
  screenToTile(px: number, py: number): { x: number; y: number };   // fractional tiles
  tileToScreen(x: number, y: number): { x: number; y: number };
  zoomAt(px: number, py: number, factor: number): void;
  clamp(): void;
}
export interface Ghost { kind: Kind; x: number; y: number; dir: Dir; ok: boolean }
export interface Overlay {
  hover: { x: number; y: number } | null;
  selected: { x: number; y: number } | null;
  ghosts: readonly Ghost[];        // placement preview, a dragged belt has many
  removing: { x: number; y: number } | null;
}
export class Renderer {
  constructor(canvas: HTMLCanvasElement);    // throws an Error with a readable message without WebGL2
  readonly camera: Camera;
  setMap(map: Uint32Array): void;
  resize(): void;                            // reads clientWidth/Height and devicePixelRatio
  draw(core: Core, alpha: number, time: number, overlay: Overlay): void;   // time in seconds
  effect(name: 'build' | 'remove' | 'invention' | 'patent' | 'sale', x: number, y: number): void;
  reducedMotion: boolean;
}
export function itemIcon(shape: number, colors: readonly [number, number, number]): string;  // cached data URL, 14x14
export function kindIcon(kind: Kind): string;                                               // cached data URL, 16x16
export function mountTitle(canvas: HTMLCanvasElement, opts: { reducedMotion: boolean; area?: HTMLElement }): () => void; // fits the logo into `area`; returns dispose
```

## `web/src/audio/`

```ts
export type Sound = 'place' | 'remove' | 'rotate' | 'error' | 'click' | 'invention' | 'patent' | 'rivalPatent'
  | 'charter' | 'contract' | 'sale' | 'win' | 'lose';
export class Audio {
  unlock(): void;                            // call from the first user gesture
  play(s: Sound): void;
  ambience(machines: number, belts: number): void;   // visible counts, called a few times per second
  music(on: boolean): void;
  setVolumes(v: { master: number; music: number; effects: number }): void;   // 0..1
  suspend(): void; resume(): void;           // tab hidden / shown
}
```

## `web/src/game/` and `web/src/ui/` (session and interface)

`game/session.ts` owns the one `Core`, the fixed 20 Hz step with an accumulator, speed (0, 1, 2, 4), autosave
in IndexedDB, events, the active tool and pointer input. React reads a zustand store that the session
refreshes at most 10 times per second; React never calls `Core` for mutations directly, it calls session
methods.

## `web/src/online/` and `server/` (optional registry)

`online/client.ts` talks to the server; `online/OnlinePanel.tsx` exports `<OnlinePanel session={...} />`.
The game never requires it. The session exposes to it:

```ts
interface OnlineHost {
  core(): Core;
  grant(amount: number): void;                         // money from a settled trade, may be negative
  visit(save: Uint8Array, owner: string): void;        // opens a read-only running factory
  leaveVisit(): void;
}
```
