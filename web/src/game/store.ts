import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Hud, KindInfo } from '../core/core';
import type { Dir, Kind } from '../core/ids';
import { SITE } from '../site/client';
import type { Telegram } from './saves';
import { SLOTS } from './slots';
import type { TutorialStep } from './tutorial';

export type Panel =
  | 'patents'
  | 'notebook'
  | 'warehouse'
  | 'contracts'
  | 'exhibition'
  | 'telegrams'
  | 'online'
  | 'settings'
  | 'help'
  | 'menu'
  | 'confirmNew'
  | 'feedback';

/** Panels that sit in the right-hand drawer; the rest are centred dialogs. */
export const DRAWERS: readonly Panel[] = ['patents', 'notebook', 'warehouse', 'contracts', 'exhibition', 'telegrams', 'online'];

export interface Settings {
  master: number;
  music: number;
  effects: number;
  musicOn: boolean;
  reducedMotion: boolean;
  server: string;
}

export interface InventionCard {
  item: number;
  /** The very first invention of the factory gets the full ceremony. */
  first: boolean;
  /** Patent granted; the card shows its stamp, then leaves. */
  stamped: boolean;
}

export interface CursorNote {
  id: number;
  text: string;
  x: number;
  y: number;
  tone: 'error' | 'info';
}

/**
 * The public site's sign-in (docs/SITE.md). `off` in every other build. `checking` until the server answered;
 * `unreachable` when it did not, which is not the same as signed out.
 */
export type Account = 'off' | 'checking' | 'out' | 'in' | 'unreachable';

export interface GameState {
  screen: 'title' | 'game';
  /** Wasm compile state for the title screen. */
  core: 'loading' | 'ready' | 'error';
  coreError: string | null;
  /** Renderer could not start (no WebGL2). */
  fatal: string | null;
  hasSave: boolean;
  hud: Hud | null;
  kinds: KindInfo[];
  tool: Kind | null;
  /** The tool direction R sets. Placement may follow the flow instead, and never writes that back here. */
  dir: Dir;
  /** The player turned (R) or picked (Q) the tool since choosing it: placement keeps `dir` and stops following the flow. */
  manual: boolean;
  /** The way the preview under the cursor faces, when it shows one; the tool hint names it. */
  facing: Dir | null;
  /** Unlocked kinds not yet chosen as a tool; saved with the meta. */
  fresh: Kind[];
  slotMemory: Kind[];
  hover: { x: number; y: number; deposit: number } | null;
  selected: { x: number; y: number } | null;
  panel: Panel | null;
  charterOpen: boolean;
  inventions: InventionCard[];
  telegrams: Telegram[];
  /** Telegram ids still floating on screen. */
  floating: number[];
  unread: number;
  tutorial: TutorialStep | null;
  notes: CursorNote[];
  speed: 1 | 2 | 4;
  paused: boolean;
  visiting: string | null;
  victory: boolean;
  lastSave: number | null;
  saveError: string | null;
  canUndo: boolean;
  /** Bumps with every store refresh (10 Hz) and every second, for panels that read the core. */
  rev: number;
  slowRev: number;
  settings: Settings;
  account: Account;
  /** The signed-in address on the public site. */
  email: string | null;
  /** The signed-in player's play history choice; null when never asked or storage is down. */
  track: boolean | null;
  accountError: string | null;
}

const SETTINGS_KEY = 'pixembly.settings';
export const SERVER_KEY = 'pixembly.server';

function loadSettings(): Settings {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: Settings = { master: 0.8, music: 0.5, effects: 0.8, musicOn: true, reducedMotion: reduced, server: '' };
  if (typeof localStorage === 'undefined') return base;
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    return { ...base, ...saved, server: localStorage.getItem(SERVER_KEY) ?? '' };
  } catch {
    return base;
  }
}

export function persistSettings(s: Settings): void {
  try {
    const { server, ...rest } = s;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));
    if (server.trim()) localStorage.setItem(SERVER_KEY, server.trim());
    else localStorage.removeItem(SERVER_KEY);
  } catch {
    // Private mode without storage: settings last for this visit only.
  }
}

export const store = createStore<GameState>()(() => ({
  screen: 'title',
  core: 'loading',
  coreError: null,
  fatal: null,
  hasSave: false,
  hud: null,
  kinds: [],
  tool: null,
  dir: 1,
  manual: false,
  facing: null,
  fresh: [],
  slotMemory: SLOTS.map((k) => k[0]!),
  hover: null,
  selected: null,
  panel: null,
  charterOpen: true,
  inventions: [],
  telegrams: [],
  floating: [],
  unread: 0,
  tutorial: null,
  notes: [],
  speed: 1,
  paused: false,
  visiting: null,
  victory: false,
  lastSave: null,
  saveError: null,
  canUndo: false,
  rev: 0,
  slowRev: 0,
  settings: loadSettings(),
  account: SITE ? 'checking' : 'off',
  email: null,
  track: null,
  accountError: null,
}));

export function useGame<T>(selector: (s: GameState) => T): T {
  return useStore(store, selector);
}
