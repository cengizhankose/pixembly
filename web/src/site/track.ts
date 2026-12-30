import { store } from '../game/store';
import { currentView, feedbackContext, sendTrack, SITE, SiteError, type FeedbackContext, type TrackBody, type TrackName, type TrackValue } from './client';

/**
 * Play history (docs/SITE.md), only for players who said yes. Nothing is written to the browser's storage, and a
 * failure stays in here: the game never hears of it.
 */

export const RHYTHM_MS = 30_000;
export const IDLE_MS = 5 * 60_000;
export const NEW_VISIT_MS = 30 * 60_000;
export const MAX_WAITING = 200;
export const MAX_BATCH = 50;
const MAX_VALUE = 80;

/** The browser, injectable so the timing can be tested without one. */
export interface TrackDeps {
  /** False without the site build: nothing starts. */
  site: boolean;
  now(): number;
  visible(): boolean;
  uuid(): string;
  context(): FeedbackContext;
  send(body: TrackBody, keepalive: boolean): Promise<void>;
  /** Runs `fn` once after `ms`; returns the cancel. */
  later(fn: () => void, ms: number): () => void;
  /** Calls `fn` on every input of the player; returns the removal. */
  listen(fn: () => void): () => void;
}

interface Waiting {
  visit: string;
  n: number;
  name: TrackName;
  value: TrackValue;
  at: number;
}

/**
 * A visit counts while the page is in use: visible, with input in the last 5 minutes. Hidden or idle, it sends what
 * waits once and stays quiet until the player is back.
 */
export class Tracker {
  private on = false;
  /** Bumped by `stop`: answers to requests sent before are ignored. */
  private round = 0;
  private visit = '';
  private visitStart = 0;
  /** `n` of the visit's next event. */
  private count = 0;
  /** A request of this visit has gone out; later events wait for the rhythm. */
  private asked = false;
  private shown = false;
  private lastInput = 0;
  private usedMs = 0;
  /** Set while the page is in use. */
  private usedSince: number | null = null;
  private awayAt = 0;
  /** The visit before a long absence, while some of its events still wait. */
  private past: { visit: string; start: number; end: number; seconds: number } | null = null;
  private waiting: Waiting[] = [];
  /** Waiting events in a request not yet answered: never sent twice at once. */
  private readonly flying = new Set<Waiting>();
  private cancel: (() => void) | null = null;
  private unlisten: (() => void) | null = null;

  constructor(private readonly deps: TrackDeps) {}

  get running(): boolean {
    return this.on;
  }

  /** After a yes, with the player signed in. */
  start(): void {
    if (this.on || !this.deps.site) return;
    this.on = true;
    const now = this.deps.now();
    this.newVisit(now);
    this.lastInput = now;
    this.awayAt = now;
    this.shown = this.deps.visible();
    if (this.shown) this.resume(now);
    this.unlisten = this.deps.listen(() => this.active());
  }

  /** Drops what waits and sends nothing more. */
  stop(): void {
    this.on = false;
    this.round++;
    this.unschedule();
    this.unlisten?.();
    this.unlisten = null;
    this.waiting = [];
    this.flying.clear();
    this.past = null;
    this.usedSince = null;
    this.usedMs = 0;
  }

  /** Sends what waits, then stops once the answers are in: before signing out, so the server still knows the player. */
  async finish(): Promise<void> {
    if (!this.on) return;
    this.on = false;
    this.unschedule();
    await Promise.all(this.flush());
    this.stop();
  }

  /** Input from the player: only a timestamp, unless it ends an idle spell. */
  active(): void {
    if (!this.on) return;
    this.lastInput = this.deps.now();
    if (this.usedSince === null && this.shown) this.resume(this.lastInput);
  }

  /** Not input by itself: a factory left alone still fulfils charters. */
  record(name: TrackName, value: TrackValue = null): void {
    if (!this.on) return;
    this.waiting.push({ visit: this.visit, n: this.count++, name, value: typeof value === 'string' ? value.slice(0, MAX_VALUE) : value, at: this.deps.now() });
    while (this.waiting.length > MAX_WAITING) {
      const i = this.waiting.findIndex((e) => !this.flying.has(e));
      if (i < 0) break;
      this.waiting.splice(i, 1);
    }
    if (!this.asked && this.usedSince !== null) {
      void this.post(false);
      this.schedule();
    }
  }

  /** The page was shown or hidden (or closed). Coming back counts as input. */
  visibility(shown: boolean): void {
    if (!this.on || shown === this.shown) return;
    this.shown = shown;
    if (shown) this.active();
    else if (this.usedSince !== null) this.pause();
    else if (this.waiting.length > 0) this.flush();
  }

  private resume(now: number): void {
    if (now - this.awayAt >= NEW_VISIT_MS) {
      this.past = this.waiting.some((e) => e.visit === this.visit) ? { visit: this.visit, start: this.visitStart, end: this.awayAt, seconds: this.seconds() } : null;
      this.waiting = this.waiting.filter((e) => e.visit === this.visit);
      this.newVisit(now);
    }
    this.usedSince = now;
    this.schedule();
  }

  /** Hidden or idle: the clock stops at the last input plus 5 minutes at most, and what waits goes once. */
  private pause(): void {
    const end = this.usedEnd();
    this.usedMs += Math.max(0, end - this.usedSince!);
    this.usedSince = null;
    this.awayAt = end;
    this.unschedule();
    this.flush();
  }

  private usedEnd(): number {
    return Math.min(this.deps.now(), this.lastInput + IDLE_MS);
  }

  private newVisit(now: number): void {
    this.visit = this.deps.uuid();
    this.visitStart = now;
    this.count = 0;
    this.asked = false;
    this.usedMs = 0;
  }

  private seconds(): number {
    const live = this.usedSince === null ? 0 : Math.max(0, this.usedEnd() - this.usedSince);
    return Math.floor((this.usedMs + live) / 1000);
  }

  private schedule(): void {
    this.unschedule();
    this.cancel = this.deps.later(() => {
      this.cancel = null;
      if (this.deps.now() - this.lastInput >= IDLE_MS) return this.pause();
      void this.post(false);
      this.schedule();
    }, RHYTHM_MS);
  }

  private unschedule(): void {
    this.cancel?.();
    this.cancel = null;
  }

  private free(): Waiting[] {
    return this.waiting.filter((e) => !this.flying.has(e));
  }

  /** The page may be gone before any answer: everything waiting goes now, and the current visit's seconds at least once. */
  private flush(): Promise<void>[] {
    const sent: Promise<void>[] = [];
    let current = false;
    for (let free = this.free(); !current || free.length > 0; free = this.free()) {
      if ((free[0]?.visit ?? this.visit) === this.visit) current = true;
      sent.push(this.post(true));
    }
    return sent;
  }

  /** Sends up to 50 waiting events of the oldest visit. They leave the queue only once the server took them. */
  private post(keepalive: boolean): Promise<void> {
    const free = this.free();
    const visit = free[0]?.visit ?? this.visit;
    const current = visit === this.visit;
    const batch = free.filter((e) => e.visit === visit).slice(0, MAX_BATCH);
    if (current) this.asked = true;
    const now = this.deps.now();
    const body: TrackBody = {
      visit,
      since: Math.max(0, now - (current ? this.visitStart : (this.past?.start ?? now))),
      away: Math.max(0, now - (current ? (this.usedSince === null ? this.awayAt : now) : (this.past?.end ?? now))),
      context: this.deps.context(),
      seconds: current ? this.seconds() : (this.past?.seconds ?? 0),
      events: batch.map((e) => ({ n: e.n, name: e.name, value: e.value, ago: Math.max(0, now - e.at) })),
    };
    for (const e of batch) this.flying.add(e);
    const round = this.round;
    let sending: Promise<void>;
    try {
      sending = this.deps.send(body, keepalive);
    } catch (e) {
      sending = Promise.reject(e);
    }
    return sending.then(
      () => {
        for (const e of batch) this.flying.delete(e);
        if (round !== this.round) return;
        const taken = new Set(batch);
        this.waiting = this.waiting.filter((e) => !taken.has(e));
        const past = this.past;
        if (past && !this.waiting.some((e) => e.visit === past.visit)) this.past = null;
      },
      (e: unknown) => {
        for (const ev of batch) this.flying.delete(ev);
        // 401 signed out, 403 no consent: the server will take nothing more. Anything else is tried with the next send.
        if (round === this.round && e instanceof SiteError && (e.status === 401 || e.status === 403)) this.stop();
      },
    );
  }
}

export const tracker = new Tracker({
  site: SITE,
  now: () => Date.now(),
  visible: () => document.visibilityState === 'visible',
  uuid: () => crypto.randomUUID(),
  context: () => feedbackContext(store.getState(), currentView()),
  send: sendTrack,
  later: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
  listen: (fn) => {
    const kinds = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    const opts = { capture: true, passive: true };
    for (const k of kinds) window.addEventListener(k, fn, opts);
    return () => {
      for (const k of kinds) window.removeEventListener(k, fn, opts);
    };
  },
});
