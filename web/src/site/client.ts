import type { Hud } from '../core/core';
import { TICKS_PER_SECOND } from '../core/ids';

/**
 * The public site's half of docs/SITE.md: an email address before play, feedback and play history. Compiled in only with
 * `VITE_PIXEMBLY_SITE=1`; every other build asks nothing of anyone.
 */
export const SITE = import.meta.env.VITE_PIXEMBLY_SITE === '1';

export const MAX_FEEDBACK = 4000;
const TIMEOUT_MS = 10_000;

export type FeedbackKind = 'bug' | 'idea' | 'hello';

export interface FeedbackContext {
  screen: 'title' | 'game';
  charter: number | null;
  minutes: number | null;
  inventions: number | null;
  buildings: number | null;
  viewport: string;
  touch: boolean;
  build: string;
}

/** The play history `name`s of docs/SITE.md. */
export type TrackName = 'factory' | 'charter' | 'invention' | 'patent' | 'won' | 'jury_lost' | 'panel';
export type TrackValue = string | number | null;

/**
 * One `/api/track` request. `since`: milliseconds since the visit began; `away`: since the page was last in use. `n`: 0, 1, 2… within the visit, the same on
 * a retry. `ago`: milliseconds between the event and the request.
 */
export interface TrackBody {
  visit: string;
  since: number;
  away: number;
  context: FeedbackContext;
  seconds: number;
  events: { n: number; name: TrackName; value: TrackValue; ago: number }[];
}

/** Who plays in this browser. `track`: the play history choice, null when never asked or storage is down. */
export interface Player {
  email: string | null;
  track: boolean | null;
}

/** A refused or unanswered call, with text a player can read. `status` 0: no answer at all. */
export class SiteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SiteError';
  }
}

export function readable(e: unknown): string {
  return e instanceof SiteError ? e.message : 'The office could not be reached. Try again.';
}

const FALLBACK: Record<number, string> = {
  400: 'That did not look right. Check it and try again.',
  401: 'Enter your email first.',
  429: 'Too many tries. Wait a little, then try again.',
  503: 'The office is closed for a moment. Try again shortly.',
};
const GARBLED = 'The office sent a garbled answer. Try again.';

/** `keepalive`: the request outlives the page, for the last send when it is hidden or closed. */
async function call(path: string, body?: unknown, keepalive = false): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const late = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new SiteError(
      late ? 'The office did not answer in time. Check your connection, then try again.' : 'No connection to the Pixembly office. Check your internet, then try again.',
      0,
    );
  }
  if (res.ok) return res;
  // The server words its refusals for players; a proxy page in between gets ours.
  let said: string | null = null;
  try {
    const v = (await res.json()) as { error?: unknown };
    if (typeof v.error === 'string' && v.error.trim()) said = v.error;
  } catch {
    // Not JSON.
  }
  throw new SiteError(said ?? FALLBACK[res.status] ?? `The office answered with an error (${res.status}). Try again in a moment.`, res.status);
}

async function playerOf(res: Response): Promise<Player> {
  let v: { email?: unknown; track?: unknown };
  try {
    v = (await res.json()) as { email?: unknown; track?: unknown };
  } catch {
    throw new SiteError(GARBLED, res.status);
  }
  return { email: typeof v.email === 'string' && v.email ? v.email : null, track: typeof v.track === 'boolean' ? v.track : null };
}

/** The signed-in address (null when signed out) and the play history choice. */
export async function getSession(): Promise<Player> {
  return playerOf(await call('/api/session'));
}

/** Returns the address as the server keeps it (trimmed, lower case), and the choice it kept. `track` false also deletes the play history kept so far. */
export async function join(email: string, news: boolean, track: boolean): Promise<Player & { email: string }> {
  const kept = await playerOf(await call('/api/join', { email, news, track }));
  if (!kept.email) throw new SiteError(GARBLED, 200);
  return { email: kept.email, track: kept.track };
}

/** Changes the play history choice; `false` also deletes what was kept. */
export async function setConsent(track: boolean): Promise<void> {
  await call('/api/consent', { track });
}

export async function sendTrack(body: TrackBody, keepalive: boolean): Promise<void> {
  await call('/api/track', body, keepalive);
}

/** How many players have the game open now. Asking is what counts this one. */
export async function getOnline(): Promise<number | null> {
  const v = (await (await call('/api/online')).json()) as { online?: unknown };
  return typeof v.online === 'number' ? v.online : null;
}

export async function leave(): Promise<void> {
  await call('/api/leave', {});
}

export async function sendFeedback(kind: FeedbackKind, text: string, context: FeedbackContext): Promise<void> {
  await call('/api/feedback', { kind, text, context });
}

/** Who plays here, asked before the engine. Without the site build nobody is asked. */
export async function checkAccount(): Promise<Player & { account: 'off' | 'in' | 'out' }> {
  if (!SITE) return { account: 'off', email: null, track: null };
  const { email, track } = await getSession();
  return { account: email ? 'in' : 'out', email, track: email ? track : null };
}

/** Facts sent along with feedback; the factory's numbers only while it is the player's own. */
export function feedbackContext(
  game: { screen: 'title' | 'game'; hud: Hud | null; visiting: string | null },
  view: { width: number; height: number; touch: boolean },
): FeedbackContext {
  const hud = game.visiting === null ? game.hud : null;
  return {
    screen: game.screen,
    charter: hud?.charter ?? null,
    minutes: hud ? Math.round(hud.tick / TICKS_PER_SECOND / 60) : null,
    inventions: hud?.inventions ?? null,
    buildings: hud?.buildings ?? null,
    viewport: `${Math.round(view.width)}x${Math.round(view.height)}`,
    touch: view.touch,
    build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev',
  };
}

export function currentView(): { width: number; height: number; touch: boolean } {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    touch: matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0,
  };
}
