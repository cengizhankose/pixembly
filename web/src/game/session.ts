import { Audio, type Sound } from '../audio';
import {
  compileCore,
  Core,
  LoadError,
  type BuildingInfo,
  type Charter,
  type Contract,
  type Exhibition,
  type GameEvent,
  type ItemInfo,
  type Rival,
  type Stats,
  type WarehouseRow,
  STRIDE,
} from '../core/core';
import { ERRORS, Ev, Kind, MAP_W, NONE, Op, Query, TICKS_PER_SECOND, type Dir } from '../core/ids';
import { claimWorldFirst } from '../online/ledger';
import type { OnlineHost } from '../online/types';
import { Renderer } from '../render';
import * as site from '../site/client';
import { tracker } from '../site/track';
import { layPath, pieceAt, placeDir, planPath, type Lookup, type PathPlan } from './flow';
import { duration, short } from './format';
import { Input } from './input';
import { readSaves, writeSave, hasSave, type SaveMeta, type Telegram } from './saves';
import { CHARTER_TITLES, KIND_NAME, UNLOCKED_BY, isPath, rotate, slotOf, pressSlot, unlockLabel, whereIs } from './slots';
import { DRAWERS, persistSettings, store, type Panel, type Settings } from './store';
import { Tutorial, tutorialText } from './tutorial';
import { applyUndo, UndoStack, type Command, type UndoAction } from './undo';

const STEP_MS = 1000 / TICKS_PER_SECOND;
const MAX_CATCHUP = 8;
const AUTOSAVE_MS = 10_000;
const PUBLISH_MS = 100;
const SLOW_MS = 1000;
const AMBIENCE_MS = 250;
const FLOAT_MS = 8000;
const NOTE_MS = 1800;
const MAX_TELEGRAMS = 80;
const SPEEDS = [1, 2, 4] as const;

export type Tile = { x: number; y: number };

/** Owns the one running `Core`, the clock, saving, events and every mutation the interface asks for. */
export class Session implements OnlineHost {
  readonly store = store;
  readonly audio = new Audio();
  renderer: Renderer | null = null;
  /** Last pointer position in client px, where cursor messages appear. */
  pointer = { x: 0, y: 0 };

  private module: WebAssembly.Module | null = null;
  private own: Core | null = null;
  private guest: Core | null = null;
  private map: Uint32Array | null = null;
  private input: Input | null = null;
  private tutorial = new Tutorial();
  private readonly undoStack = new UndoStack();
  private readonly items = new Map<number, ItemInfo>();
  private itemsRev = -1;
  private readonly spots = new Map<number, Tile>();
  private readonly rivalNews = new Set<string>();
  private readonly frameSounds = new Set<Sound>();
  private ownCamera: { x: number; y: number; zoom: number } | null = null;
  /** Whether the charter card was open before a visit: the host's charter is not the player's. */
  private charterBeforeVisit = true;
  private hadInvention = false;
  /** Bonus of the active charter, read ahead: by the time its event arrives the core already shows the next one. */
  private charterBonus = 0;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private alpha = 0;
  private lastPublish = 0;
  private lastSlow = 0;
  private lastAmbience = 0;
  private sinceSave = 0;
  private saveSoon = false;
  private saving: Promise<void> = Promise.resolve();
  private hidden = false;
  private nextId = 1;
  private unlockedAudio = false;

  get active(): Core | null {
    return this.guest ?? this.own;
  }

  get visiting(): boolean {
    return this.guest !== null;
  }

  // ── Lifecycle ────────────────────────────────────────────────────────

  async boot(): Promise<void> {
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    this.applySettings(store.getState().settings);
    store.setState({ hasSave: await hasSave() });
    await this.checkPlayer();
  }

  /** On the public site the engine is asked for only once the server knows the player; other builds go straight on. */
  async checkPlayer(): Promise<void> {
    store.setState({ account: site.SITE ? 'checking' : 'off', accountError: null });
    try {
      const { account, email, track } = await site.checkAccount();
      store.setState({ account, email, track });
      if (account === 'in' && track) tracker.start();
    } catch (e) {
      store.setState({ account: 'unreachable', accountError: site.readable(e) });
      return;
    }
    if (store.getState().account !== 'out') await this.loadModule();
  }

  /** Public site: remembers the player, then loads the engine. Throws a `SiteError` worded for the gate. */
  async join(address: string, news: boolean, track: boolean): Promise<void> {
    const kept = await site.join(address, news, track);
    store.setState({ email: kept.email, track: kept.track });
    await this.loadModule();
    // A refused engine clears the address again: the cookie did not stick.
    if (store.getState().email === null) {
      throw new site.SiteError('This browser did not keep the sign-in. Allow cookies for this site, then try again.', 401);
    }
    store.setState({ account: 'in' });
    if (kept.track) tracker.start();
  }

  /** Public site: saves, sends the play history still waiting, forgets the address in this browser and goes back to the gate. Throws a `SiteError`. */
  async leave(): Promise<void> {
    this.saveNow();
    await this.saving;
    await tracker.finish();
    try {
      await site.leave();
    } catch (e) {
      if (store.getState().track) tracker.start();
      throw e;
    }
    this.quitToTitle();
    this.signedOut();
  }

  /** The server no longer knows this browser: the gate shows on the title; a running factory plays on. */
  signedOut(): void {
    tracker.stop();
    store.setState({ account: 'out', email: null, track: null });
  }

  /** Public site: the play history choice. A no stops the tracker before asking, so nothing more is sent. Throws a `SiteError`. */
  async setConsent(track: boolean): Promise<void> {
    if (!track) tracker.stop();
    await site.setConsent(track);
    store.setState({ track });
    if (track) tracker.start();
  }

  /** Play history of the player's own factory; never while visiting. */
  private track(name: site.TrackName, value: site.TrackValue = null): void {
    if (!this.guest) tracker.record(name, value);
  }

  async loadModule(): Promise<void> {
    store.setState({ core: 'loading', coreError: null });
    try {
      this.module = await compileCore();
      store.setState({ core: 'ready' });
    } catch (e) {
      if (site.SITE && e instanceof LoadError && e.status === 401) return this.signedOut();
      store.setState({ core: 'error', coreError: e instanceof Error ? e.message : 'The game engine could not load' });
    }
  }

  /** Binds the game canvas; returns the detach function. */
  attach(canvas: HTMLCanvasElement): () => void {
    try {
      this.renderer = new Renderer(canvas);
    } catch (e) {
      store.setState({ fatal: e instanceof Error ? e.message : 'This browser cannot draw the factory (WebGL2 is needed)' });
      return () => undefined;
    }
    this.renderer.reducedMotion = store.getState().settings.reducedMotion;
    if (this.map) this.renderer.setMap(this.map);
    this.input = new Input(canvas, this);
    const resize = new ResizeObserver(() => this.renderer?.resize());
    resize.observe(canvas);
    this.renderer.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    return () => {
      cancelAnimationFrame(this.raf);
      resize.disconnect();
      this.input?.dispose();
      this.input = null;
      this.renderer = null;
    };
  }

  /** First user gesture: browsers only start audio from one. */
  gesture(): void {
    if (this.unlockedAudio) return;
    this.unlockedAudio = true;
    this.audio.unlock();
    this.audio.music(store.getState().settings.musicOn);
  }

  private start(core: Core, meta: SaveMeta | null, fresh: boolean): void {
    if (this.guest) this.leaveVisit();
    this.own?.drop();
    this.own = core;
    this.map = core.map();
    this.renderer?.setMap(this.map);
    this.items.clear();
    this.spots.clear();
    this.rivalNews.clear();
    this.undoStack.clear();
    this.tutorial = new Tutorial(meta?.tutorial);
    const hud = core.hud();
    if (!meta) this.tutorial.syncCharter(hud.charter);
    this.syncTutorialGoals();
    this.hadInvention = hud.inventions > 0;
    this.charterBonus = core.query(Query.charter).bonus ?? 0;
    if (meta?.camera && this.renderer) Object.assign(this.renderer.camera, meta.camera);
    this.renderer?.camera.clamp();
    this.acc = 0;
    this.sinceSave = 0;
    const telegrams = meta?.telegrams ?? [];
    this.nextId = telegrams.reduce((m, t) => Math.max(m, t.id), 0) + 1;
    store.setState({
      screen: 'game',
      hud,
      kinds: core.query(Query.kinds),
      tool: null,
      selected: null,
      panel: null,
      inventions: [],
      telegrams,
      floating: [],
      unread: 0,
      notes: [],
      paused: false,
      victory: false,
      visiting: null,
      canUndo: false,
      slotMemory: meta?.slotMemory ?? store.getState().slotMemory,
      fresh: meta?.fresh ?? [],
      tutorial: this.tutorial.current,
      // Endless mode has no goals to show: the card starts folded there.
      charterOpen: hud.charter <= 8,
    });
    if (fresh) {
      this.telegram(
        'story',
        'From the Board of Trade',
        'Your plot is granted and the ore lies waiting. Build well and file your patents before the rivals do. STOP.',
      );
    }
    const step = this.tutorial.current;
    if (step && fresh) this.telegram('tutorial', step.title, tutorialText(step), false);
  }

  newFactory(): void {
    if (store.getState().hasSave || this.own) this.openPanel('confirmNew');
    else this.confirmNewFactory();
  }

  confirmNewFactory(): void {
    if (!this.module) return this.note('The game engine is still loading');
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    this.start(Core.create(this.module, seed), null, true);
    this.saveNow();
    this.track('factory', 'new');
  }

  async continueGame(): Promise<void> {
    if (!this.module) return this.note('The game engine is still loading');
    if (this.own) {
      store.setState({ screen: 'game', panel: null });
      this.track('factory', 'continue');
      return;
    }
    let records;
    try {
      records = await readSaves();
    } catch (e) {
      store.setState({ saveError: e instanceof Error ? e.message : 'Storage is blocked in this browser' });
      return;
    }
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      try {
        const core = Core.load(this.module, rec.bytes);
        this.start(core, rec.meta, false);
        this.track('factory', 'continue');
        if (i > 0) {
          this.telegram('story', 'Save restored', 'The newest save was damaged, so the one before it was opened. STOP.');
        }
        return;
      } catch {
        // Try the older save.
      }
    }
    store.setState({
      saveError: 'Your saved factory could not be read. Start a new factory or import a save file in Settings.',
    });
  }

  quitToTitle(): void {
    this.saveNow();
    if (this.guest) this.leaveVisit();
    store.setState({ screen: 'title', panel: null, tool: null, selected: null, hasSave: this.own !== null || store.getState().hasSave });
  }

  // ── Clock ────────────────────────────────────────────────────────────

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(250, Math.max(0, now - this.last));
    this.last = now;
    const core = this.active;
    const r = this.renderer;
    if (!core || !r) return;
    const s = store.getState();
    if (s.screen !== 'game') return;

    this.input?.update(dt / 1000);
    const running = !s.paused && !this.hidden && !s.victory;
    if (running) {
      this.acc += dt * s.speed;
      let ticks = Math.floor(this.acc / STEP_MS);
      if (ticks > MAX_CATCHUP) {
        ticks = MAX_CATCHUP;
        this.acc = 0;
      } else {
        this.acc -= ticks * STEP_MS;
      }
      if (ticks > 0) core.step(ticks);
      this.alpha = this.acc / STEP_MS;
      this.handle(core.events());
      if (!this.guest) this.sinceSave += dt;
    }

    r.draw(core, this.alpha, now / 1000, this.input?.overlay() ?? { hover: null, selected: null, ghosts: [], removing: null });
    this.frameSounds.clear();

    if (now - this.lastPublish >= PUBLISH_MS) this.publish(now);
    if (now - this.lastAmbience >= AMBIENCE_MS) this.ambience(now);
    if (this.saveSoon || this.sinceSave >= AUTOSAVE_MS) this.saveNow();
  };

  private publish(now: number): void {
    const core = this.active;
    if (!core) return;
    this.lastPublish = now;
    const s = store.getState();
    const hud = core.hud();
    const slow = now - this.lastSlow >= SLOW_MS;
    if (slow) this.lastSlow = now;
    const kindsChanged = !s.hud || s.hud.unlocked !== hud.unlocked;
    store.setState({
      hud,
      rev: s.rev + 1,
      slowRev: slow ? s.slowRev + 1 : s.slowRev,
      canUndo: this.undoStack.size > 0 && !this.guest,
      ...(kindsChanged || slow ? { kinds: core.query(Query.kinds) } : {}),
    });
    if (kindsChanged && this.input) this.input.refresh();
    // Deliveries change goals without a tutorial event: once a second is enough to pass a met step.
    if (slow && this.syncTutorialGoals()) this.tutorialAdvanced();
  }

  private ambience(now: number): void {
    this.lastAmbience = now;
    const core = this.active;
    const r = this.renderer;
    if (!core || !r) return;
    const c = r.camera;
    const w = (window.innerWidth / c.zoom) / 2 + 1;
    const h = (window.innerHeight / c.zoom) / 2 + 1;
    const b = core.buildings(Math.floor(c.x - w), Math.floor(c.y - h), Math.ceil(c.x + w), Math.ceil(c.y + h));
    let belts = 0;
    let machines = 0;
    for (let i = 2; i < b.length; i += STRIDE) {
      if (b[i]! <= Kind.express) belts++;
      else machines++;
    }
    this.audio.ambience(machines, belts);
  }

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.hidden = true;
      this.saveNow();
      tracker.visibility(false);
      this.audio.suspend();
    } else {
      this.hidden = false;
      tracker.visibility(true);
      this.last = performance.now();
      this.acc = 0;
      this.audio.resume();
    }
  };

  private onPageHide = (): void => {
    this.saveNow();
    tracker.visibility(false);
  };

  setSpeed(speed: 1 | 2 | 4): void {
    store.setState({ speed, paused: false });
  }

  togglePause(): void {
    store.setState({ paused: !store.getState().paused });
  }

  faster(): void {
    const s = store.getState();
    if (s.paused) return store.setState({ paused: false });
    const i = SPEEDS.indexOf(s.speed);
    store.setState({ speed: SPEEDS[Math.min(SPEEDS.length - 1, i + 1)]! });
  }

  slower(): void {
    const s = store.getState();
    const i = SPEEDS.indexOf(s.speed);
    if (i === 0) store.setState({ paused: true });
    else store.setState({ speed: SPEEDS[i - 1]! });
  }

  // ── Events ───────────────────────────────────────────────────────────

  private sound(s: Sound): void {
    if (this.frameSounds.has(s)) return;
    this.frameSounds.add(s);
    this.audio.play(s);
  }

  private handle(events: GameEvent[]): void {
    if (this.guest) return;
    const r = this.renderer;
    let advanced = false;
    for (const ev of events) {
      const [type, a, b, c] = ev;
      // A step that wants a deposit (the first extractor on Iron Ore) is told what the build stands on.
      const want = type === Ev.built ? this.tutorial.wantsDeposit(a) : null;
      const deposit = want === null ? undefined : (this.item(this.depositAt(b, c))?.name ?? 'bare ground');
      if (this.tutorial.feed(ev, deposit)) advanced = true;
      if (want !== null && deposit !== want) {
        this.note(`That's ${deposit}. The charter wants ${want}. Removing the extractor refunds it in full.`, 'info');
      }
      switch (type) {
        case Ev.built:
          r?.effect('build', b, c);
          this.sound('place');
          break;
        case Ev.removed:
          r?.effect('remove', b, c);
          this.sound('remove');
          break;
        case Ev.rotated:
          this.sound('rotate');
          break;
        case Ev.invention:
          this.invention(a, b, c);
          break;
        case Ev.patented:
          this.patented(a);
          break;
        case Ev.rivalPatent: {
          this.items.delete(b);
          const firm = this.rivalName(a);
          const item = this.item(b);
          this.sound('rivalPatent');
          this.telegram(
            'rival',
            'Patent lost to a rival',
            `${firm} has patented ${item?.name ?? 'an invention'}. They take a share of its sales until you buy a license. STOP.`,
          );
          break;
        }
        case Ev.rivalProgress: {
          const key = `${a}:${b}`;
          if (c >= 75 && !this.rivalNews.has(key)) {
            this.rivalNews.add(key);
            const item = this.item(b);
            this.telegram(
              'rival',
              'From the Gazette',
              `${this.rivalName(a)} is ${c}% of the way to ${item?.name ?? 'a new invention'}. Make it first to take the patent. STOP.`,
            );
          }
          break;
        }
        case Ev.charter: {
          this.sound('charter');
          const unlocked = (Object.keys(UNLOCKED_BY).map(Number) as Kind[]).filter((k) => UNLOCKED_BY[k] === a);
          const names = unlocked.map((k) => `${KIND_NAME[k]} (${whereIs(k)})`).join(', ');
          this.telegram(
            'story',
            `Charter ${a} fulfilled`,
            a >= 8
              ? 'The Great Exhibition is yours. The works run on as long as you like. STOP.'
              : `${CHARTER_TITLES[a - 1] ?? 'Charter'} is done.${names ? ` New: ${names}.` : ''} The next charter awaits. STOP.`,
            true,
            this.charterBonus,
          );
          this.charterBonus = this.own?.query(Query.charter).bonus ?? 0;
          // `a` is the charter just fulfilled; the core already counts the next one.
          this.track('charter', a);
          const s = store.getState();
          store.setState({
            fresh: [...s.fresh, ...unlocked.filter((k) => !s.fresh.includes(k))],
            ...(a >= 8 ? { charterOpen: false } : {}),
          });
          this.saveSoon = true;
          break;
        }
        case Ev.contractNew: {
          const k = this.contracts().find((x) => x.slot === a);
          const item = k ? this.item(k.item) : null;
          this.telegram(
            'market',
            'New contract offered',
            k && item ? `${k.customer} wants ${k.need} ${item.name} and pays ${short(k.pay)}. See the contracts board. STOP.` : 'A customer has an offer on the contracts board. STOP.',
          );
          break;
        }
        case Ev.contractDone:
          this.sound('contract');
          this.telegram('market', 'Contract fulfilled', `Payment received: ${short(b)}. The customer is well pleased. STOP.`);
          break;
        case Ev.contractLost:
          this.telegram('market', 'Contract lapsed', 'A contract ran out of time. No penalty, but no payment either. STOP.');
          break;
        case Ev.won:
          this.sound('win');
          store.setState({ victory: true, panel: null });
          this.saveSoon = true;
          this.track('won');
          break;
        case Ev.juryLost:
          this.sound('lose');
          this.track('jury_lost');
          this.telegram(
            'story',
            'The jury has spoken',
            `They scored your hall ${short(a)} against ${short(b)} for the best rival. Swap in finer exhibits and call them again. STOP.`,
          );
          break;
        case Ev.investor:
          this.telegram(
            'story',
            'An investor steps in',
            `A gentleman of means believes in your works and advances ${short(a)}. Spend it wisely. STOP.`,
          );
          break;
      }
    }
    // Goals are read after the frame's events so a step already met (a patent filed in charter 1) never shows.
    if (advanced) {
      this.syncTutorialGoals();
      this.tutorialAdvanced();
    }
  }

  /** Feeds the active charter's goals to the tutorial; true when its step changed. */
  private syncTutorialGoals(): boolean {
    const core = this.own;
    if (!core || this.guest || this.tutorial.done) return false;
    const charter = core.query(Query.charter);
    return this.tutorial.goals(charter.n, charter.goals.map((g) => g.have >= g.need));
  }

  private tutorialAdvanced(): void {
    const step = this.tutorial.current;
    store.setState({ tutorial: step });
    if (step) this.telegram('tutorial', step.title, tutorialText(step), false);
  }

  skipTutorial(): void {
    this.tutorial.skip();
    store.setState({ tutorial: null });
  }

  private invention(item: number, x: number, y: number): void {
    this.items.delete(item);
    this.spots.set(item, { x, y });
    this.renderer?.effect('invention', x, y);
    this.sound('invention');
    this.saveSoon = true;
    const info = this.item(item);
    if (!info || info.raw || info.scrap) return;
    this.track('invention', info.name);
    const s = store.getState();
    if (s.inventions.some((c) => c.item === item)) return;
    const first = !this.hadInvention;
    this.hadInvention = true;
    store.setState({ inventions: [...s.inventions, { item, first, stamped: false }].slice(-30) });
  }

  private patented(item: number): void {
    this.items.delete(item);
    this.sound('patent');
    const spot = this.spots.get(item);
    if (spot) this.renderer?.effect('patent', spot.x, spot.y);
    void claimWorldFirst(this, item);
    const name = this.item(item)?.name;
    if (name) this.track('patent', name);
    const s = store.getState();
    if (!s.inventions.some((c) => c.item === item)) return;
    store.setState({ inventions: s.inventions.map((c) => (c.item === item ? { ...c, stamped: true } : c)) });
    window.setTimeout(() => this.dismissInvention(item), s.settings.reducedMotion ? 600 : 1100);
  }

  dismissInvention(item: number): void {
    store.setState({ inventions: store.getState().inventions.filter((c) => c.item !== item) });
  }

  dismissAllInventions(): void {
    store.setState({ inventions: [] });
  }

  private rivalName(id: number): string {
    const r = this.rivals().find((x) => x.id === id);
    return r ? r.firm : 'A rival works';
  }

  // ── Messages ─────────────────────────────────────────────────────────

  /** `money`: paid with the message (a charter bonus), shown with the coin. */
  telegram(kind: Telegram['kind'], title: string, text: string, float = true, money = 0): void {
    const s = store.getState();
    const t: Telegram = { id: this.nextId++, kind, title, text, tick: s.hud?.tick ?? 0, ...(money > 0 ? { money } : {}) };
    store.setState({
      telegrams: [...s.telegrams, t].slice(-MAX_TELEGRAMS),
      floating: float ? [...s.floating, t.id].slice(-3) : s.floating,
      unread: s.panel === 'telegrams' ? 0 : s.unread + 1,
    });
    if (float) window.setTimeout(() => this.unfloat(t.id), FLOAT_MS);
  }

  unfloat(id: number): void {
    store.setState({ floating: store.getState().floating.filter((f) => f !== id) });
  }

  /** A short message at the cursor; every core error goes through here. */
  note(text: string, tone: 'error' | 'info' = 'error'): void {
    const id = this.nextId++;
    const s = store.getState();
    store.setState({ notes: [...s.notes, { id, text, x: this.pointer.x, y: this.pointer.y, tone }].slice(-4) });
    window.setTimeout(() => store.setState({ notes: store.getState().notes.filter((n) => n.id !== id) }), NOTE_MS);
  }

  private fail(code: number, op?: Op, a = 0): void {
    this.note(this.explain(code, op, a));
    this.sound('error');
  }

  /** What went wrong and what to do about it, short enough for the cursor note. */
  private explain(code: number, op?: Op, a = 0): string {
    const money = short(this.own?.hud().money ?? 0);
    if (op === Op.place) {
      const kind = a as Kind;
      const name = KIND_NAME[kind] ?? 'That';
      const info = store.getState().kinds.find((k) => k.kind === kind);
      switch (code) {
        case -2: {
          const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
          return `Tile is occupied: remove it with ${touch ? 'a long press' : 'right click'}`;
        }
        case -4:
          return `${name} costs ${short(info?.cost ?? 0)}, you have ${money}.`;
        case -5:
          return `${name} unlocks with ${unlockLabel(kind)}`;
        case -8:
          return `That ${name} already faces this way`;
        case -9: {
          const need = info ? this.item(info.needs_item) : null;
          if (need) return `${name} needs a ${need.name} in the warehouse: tick Keep on it in the Notebook`;
        }
      }
    } else if (op === Op.patent || op === Op.license) {
      const it = this.item(a);
      const what = op === Op.patent ? 'patent' : 'license';
      if (code === -4 && it) return `The ${what} costs ${short(op === Op.patent ? it.fee : it.license)}, you have ${money}.`;
      if (code === -8) return `You already hold that ${what}`;
      if (op === Op.patent && code === -9) return 'Make one first, then file the patent';
      if (op === Op.patent && code === -7) return it && it.owner >= 2 ? 'A rival holds that patent: buy a license instead' : 'Raw goods and scrap cannot be patented';
    } else if (op === Op.judge) {
      if (code === -9) return 'The jury needs five exhibits in the Hall';
      if (code === -5) return 'The jury sits during charter 8';
      if (code === -7) {
        const ex = this.exhibition();
        return ex ? `The jury sits again in ${duration(ex.retry_in)}` : 'The jury is not ready yet';
      }
    } else if (code === -7 && (op === Op.rotate || op === Op.pack)) {
      return `The Exhibition Hall cannot be ${op === Op.rotate ? 'turned' : 'packed'}`;
    } else if (code === -7 && op === Op.configure) {
      return 'Only a Sorter takes a filter';
    } else if (code === -9 && op === Op.sell) {
      return 'None of that in the warehouse';
    } else if (code === -6 && (op === Op.acceptContract || op === Op.declineContract)) {
      return 'That offer has gone';
    }
    return ERRORS[code] ?? 'That cannot be done';
  }

  // ── Building ─────────────────────────────────────────────────────────

  private command(op: Op, a = 0, b = 0, c = 0, d = 0, quiet = false): number {
    const core = this.own;
    if (!core) return -6;
    if (this.guest) {
      if (!quiet) this.note('You are visiting. Return to your own factory to build.');
      return -7;
    }
    const r = core.command(op, a, b, c, d);
    if (r < 0 && !quiet) this.fail(r, op, a);
    return r;
  }

  check(kind: Kind, x: number, y: number, dir: Dir): boolean {
    return this.own !== null && !this.guest && this.own.check(kind, x, y, dir) >= 0;
  }

  /** The player's own buildings, for placement; nothing while visiting. */
  private readonly at: Lookup = (x, y) => (this.own && !this.guest ? pieceAt(this.own, x, y) : null);
  private readonly quietCommand: Command = (op, a, b, c, d) => this.command(op, a, b, c, d, true);

  /** Direction a building of `kind` takes at `x, y`: along the flow it continues, unless the tool was turned by hand. */
  placeDir(kind: Kind, x: number, y: number): Dir {
    const s = store.getState();
    return placeDir(kind, { x, y }, this.at, s.dir, s.manual);
  }

  /** What a path tool lays along `trail` (one tile for a click), extractor turn included. */
  planPath(kind: Kind, trail: readonly Tile[]): PathPlan {
    const s = store.getState();
    return planPath(kind, trail, this.at, s.dir, s.manual);
  }

  buildingAt(x: number, y: number): BuildingInfo | null {
    const core = this.active;
    if (!core || x < 0 || y < 0 || x >= MAP_W || y >= MAP_W) return null;
    return core.buildingAt(x, y);
  }

  /** Raw resource index under a tile, or -1. */
  depositAt(x: number, y: number): number {
    if (!this.map || x < 0 || y < 0 || x >= MAP_W || y >= MAP_W) return -1;
    return (this.map[y * MAP_W + x]! & 0xff) - 1;
  }

  place(kind: Kind, x: number, y: number, dir: Dir, group: UndoAction[], quiet = false): boolean {
    const r = this.command(Op.place, kind, x, y, dir, quiet);
    if (r < 0) return false;
    group.push({ t: 'place', kind, x, y, dir });
    return true;
  }

  /** Lays a planned path as one undo group, the extractor's turn included. */
  placePath(kind: Kind, plan: PathPlan): void {
    const { group, touched, error } = layPath(kind, plan, this.at, this.quietCommand);
    this.pushUndo(group);
    if (error === -4 && touched > 0) {
      const cost = store.getState().kinds.find((k) => k.kind === kind)?.cost ?? 0;
      this.note(`Laid ${touched} of ${plan.steps.length}: each ${KIND_NAME[kind]} costs ${short(cost)}, you have ${short(this.own?.hud().money ?? 0)}.`);
      this.sound('error');
    } else if (touched === 0 && error < 0) {
      this.fail(error, Op.place, kind);
    }
  }

  removeAt(x: number, y: number, group: UndoAction[], quiet = false): boolean {
    const b = this.buildingAt(x, y);
    if (!b) {
      if (!quiet) this.fail(-6);
      return false;
    }
    if (this.command(Op.remove, x, y, 0, 0, quiet) < 0) return false;
    group.push({ t: 'remove', kind: b.kind, x: b.x, y: b.y, dir: b.dir, filter: b.filter });
    const sel = store.getState().selected;
    if (sel && sel.x === b.x && sel.y === b.y) store.setState({ selected: null });
    return true;
  }

  rotateAt(x: number, y: number, back: boolean): void {
    const b = this.buildingAt(x, y);
    if (!b) return this.fail(-6);
    const to = rotate(b.dir, back);
    if (this.command(Op.rotate, b.x, b.y, to) >= 0) this.pushUndo([{ t: 'rotate', x: b.x, y: b.y, from: b.dir, to }]);
  }

  pushUndo(group: UndoAction[]): void {
    this.undoStack.push(group);
    store.setState({ canUndo: this.undoStack.size > 0 });
  }

  undo(): void {
    if (this.guest) return;
    const actions = this.undoStack.pop();
    if (!actions) return this.note('Nothing to undo', 'info');
    applyUndo(actions, (op, a, b, c, d, quiet) => this.command(op, a, b, c, d, quiet));
    store.setState({ canUndo: this.undoStack.size > 0 });
  }

  configureSorter(x: number, y: number, item: number): void {
    if (this.command(Op.configure, x, y, item === NONE ? -1 : item) >= 0) this.sound('click');
  }

  pack(x: number, y: number): void {
    const b = this.buildingAt(x, y);
    if (!b) return this.fail(-6);
    if (this.command(Op.pack, b.x, b.y) >= 0) {
      store.setState({ selected: null });
      this.note(`${KIND_NAME[b.kind]} packed into a crate. Place it again from the toolbar at no cost.`, 'info');
    }
  }

  select(tile: Tile | null): void {
    if (!tile) return store.setState({ selected: null });
    const b = this.buildingAt(tile.x, tile.y);
    store.setState({ selected: b ? { x: b.x, y: b.y } : null });
    if (b) this.sound('click');
  }

  hover(tile: Tile | null): void {
    const cur = store.getState().hover;
    if (!tile) {
      if (cur) store.setState({ hover: null });
      return;
    }
    if (cur && cur.x === tile.x && cur.y === tile.y) return;
    store.setState({ hover: { x: tile.x, y: tile.y, deposit: this.depositAt(tile.x, tile.y) } });
  }

  // ── Tools ────────────────────────────────────────────────────────────

  private unlocked = (k: Kind): boolean => store.getState().kinds.find((i) => i.kind === k)?.unlocked ?? false;

  pressSlot(slot: number): void {
    const s = store.getState();
    if (this.guest) return this.note('You are visiting. Return to your own factory to build.');
    const r = pressSlot(slot, s.tool, s.slotMemory, this.unlocked);
    if (r.locked !== null) {
      this.note(`${KIND_NAME[r.locked]} unlocks with ${unlockLabel(r.locked)}`);
      this.sound('error');
      return;
    }
    this.setTool(r.tool);
  }

  chooseKind(kind: Kind): void {
    if (!this.unlocked(kind)) {
      this.note(`${KIND_NAME[kind]} unlocks with ${unlockLabel(kind)}`);
      return this.sound('error');
    }
    this.setTool(kind);
  }

  /** `dir`: the tool faces that way by the player's choice (pick), so it stops following the flow. */
  setTool(tool: Kind | null, dir?: Dir): void {
    const s = store.getState();
    const memory = s.slotMemory.slice();
    if (tool !== null) memory[slotOf(tool)] = tool;
    store.setState({
      tool,
      ...(dir !== undefined ? { dir, manual: true } : tool !== s.tool ? { manual: false } : {}),
      slotMemory: memory,
      selected: tool === null ? s.selected : null,
      ...(tool !== null && s.fresh.includes(tool) ? { fresh: s.fresh.filter((k) => k !== tool) } : {}),
    });
    this.input?.refresh();
    this.sound('click');
  }

  rotateTool(back: boolean): void {
    const s = store.getState();
    if (s.tool !== null) {
      // Turns from the way the preview faces now; from here on the tool keeps the player's direction.
      const shown = s.manual || !s.hover ? s.dir : this.toolDir(s.tool, s.hover);
      store.setState({ dir: rotate(shown, back), manual: true });
      this.input?.refresh();
      return this.sound('rotate');
    }
    const at = s.hover ?? s.selected;
    if (at && this.buildingAt(at.x, at.y)) this.rotateAt(at.x, at.y, back);
  }

  /** Q: the kind under the cursor becomes the tool, facing the same way. */
  pick(): void {
    const h = store.getState().hover;
    const b = h ? this.buildingAt(h.x, h.y) : null;
    if (!b) return this.note('Point at a building to pick it', 'info');
    if (!this.unlocked(b.kind)) return this.note(`${KIND_NAME[b.kind]} unlocks with ${unlockLabel(b.kind)}`);
    this.setTool(b.kind, b.dir);
  }

  /** The way `kind` would face if placed at `t` now (1x1 kinds; a big building uses the tool direction). */
  private toolDir(kind: Kind, t: Tile): Dir {
    return isPath(kind) ? (this.planPath(kind, [t]).steps[0]?.dir ?? store.getState().dir) : this.placeDir(kind, t.x, t.y);
  }

  /** Esc: the newest thing on screen goes first; with nothing left it opens the menu. */
  escape(): void {
    const s = store.getState();
    if (s.victory) return this.continueEndless();
    if (s.panel) return this.openPanel(null);
    if (s.tool !== null) return this.setTool(null);
    if (s.selected) return store.setState({ selected: null });
    this.openPanel('menu');
  }

  openPanel(panel: Panel | null): void {
    const s = store.getState();
    if (panel && panel !== s.panel) this.track('panel', panel);
    store.setState({
      panel,
      unread: panel === 'telegrams' ? 0 : s.unread,
      selected: panel && DRAWERS.includes(panel) ? null : s.selected,
    });
    if (panel) this.sound('click');
  }

  togglePanel(panel: Panel): void {
    this.openPanel(store.getState().panel === panel ? null : panel);
  }

  continueEndless(): void {
    store.setState({ victory: false });
  }

  isPathTool(): boolean {
    return isPath(store.getState().tool);
  }

  // ── Economy ──────────────────────────────────────────────────────────

  patent(item: number): void {
    this.command(Op.patent, item);
  }

  patentAll(items: readonly number[]): void {
    for (const i of items) if (this.command(Op.patent, i) < 0) break;
  }

  license(item: number): void {
    if (this.command(Op.license, item) >= 0) {
      this.items.delete(item);
      this.sound('patent');
      this.note('License bought: full price on every sale', 'info');
    }
  }

  keep(item: number, on: boolean): void {
    if (this.command(Op.keep, item, on ? 1 : 0) >= 0) this.items.delete(item);
  }

  sell(item: number, count = -1): void {
    if (this.command(Op.sell, item, count) >= 0) this.audio.play('sale');
  }

  acceptContract(slot: number): void {
    if (this.command(Op.acceptContract, slot) >= 0) this.sound('click');
  }

  declineContract(slot: number): void {
    this.command(Op.declineContract, slot);
  }

  judge(): void {
    this.command(Op.judge);
  }

  withdrawExhibit(slot: number): void {
    this.command(Op.withdrawExhibit, slot);
  }

  // ── Queries for panels ───────────────────────────────────────────────

  /** Item details, cached for a second (and dropped when its patent changes hands). */
  item(i: number): ItemInfo | null {
    const core = this.active;
    if (!core || i < 0 || i === NONE) return null;
    const rev = store.getState().slowRev;
    if (rev !== this.itemsRev) {
      this.items.clear();
      this.itemsRev = rev;
    }
    let info = this.items.get(i);
    if (!info) {
      info = core.query(Query.item, i);
      this.items.set(i, info);
    }
    return info;
  }

  inventionList(): number[] {
    return this.active?.query(Query.inventions) ?? [];
  }
  warehouse(): WarehouseRow[] {
    return this.active?.query(Query.warehouse) ?? [];
  }
  charter(): Charter | null {
    return this.active?.query(Query.charter) ?? null;
  }
  contracts(): Contract[] {
    return this.active?.query(Query.contracts) ?? [];
  }
  rivals(): Rival[] {
    return this.active?.query(Query.rivals) ?? [];
  }
  exhibition(): Exhibition | null {
    return this.active?.query(Query.exhibition) ?? null;
  }
  stats(): Stats | null {
    return this.active?.query(Query.stats) ?? null;
  }

  // ── Saving ───────────────────────────────────────────────────────────

  saveNow(): void {
    this.saveSoon = false;
    this.sinceSave = 0;
    const core = this.own;
    if (!core) return;
    const s = store.getState();
    const cam = this.guest ? this.ownCamera : this.renderer ? { x: this.renderer.camera.x, y: this.renderer.camera.y, zoom: this.renderer.camera.zoom } : null;
    const rec = {
      bytes: core.save(),
      at: Date.now(),
      meta: { tutorial: this.tutorial.state(), telegrams: s.telegrams, slotMemory: s.slotMemory, camera: cam, fresh: s.fresh },
    };
    this.saving = this.saving
      .then(() => writeSave(rec))
      .then(() => store.setState({ lastSave: rec.at, saveError: null, hasSave: true }))
      .catch((e: unknown) =>
        store.setState({
          saveError: `Autosave failed: ${e instanceof Error ? e.message : 'storage is unavailable'}. Export your factory to keep it.`,
        }),
      );
  }

  /** Downloads the open factory, or the stored save from the title screen. */
  async exportSave(): Promise<void> {
    let bytes = this.own?.save() ?? null;
    if (!bytes) {
      try {
        bytes = (await readSaves())[0]?.bytes ?? null;
      } catch {
        bytes = null;
      }
    }
    if (!bytes) return this.note('There is no saved factory to export', 'info');
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pixembly-${new Date().toISOString().slice(0, 10)}.pixembly`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.note('Save file downloaded', 'info');
  }

  /** Returns an error message for the settings panel, or null on success. */
  async importSave(file: File): Promise<string | null> {
    if (!this.module) return 'The game engine is still loading. Try again in a moment.';
    const bytes = new Uint8Array(await file.arrayBuffer());
    let core: Core;
    try {
      core = Core.load(this.module, bytes);
    } catch (e) {
      return e instanceof Error ? e.message : 'This file is not a Pixembly save';
    }
    this.start(core, null, false);
    this.saveNow();
    this.note('Factory imported', 'info');
    return null;
  }

  // ── Settings ─────────────────────────────────────────────────────────

  updateSettings(patch: Partial<Settings>): void {
    const next = { ...store.getState().settings, ...patch };
    store.setState({ settings: next });
    persistSettings(next);
    this.applySettings(next);
  }

  private applySettings(s: Settings): void {
    this.audio.setVolumes({ master: s.master, music: s.music, effects: s.effects });
    if (this.unlockedAudio) this.audio.music(s.musicOn);
    if (this.renderer) this.renderer.reducedMotion = s.reducedMotion;
    document.documentElement.classList.toggle('reduce-motion', s.reducedMotion);
  }

  // ── OnlineHost ───────────────────────────────────────────────────────

  core(): Core {
    const c = this.own;
    if (!c) throw new Error('Open your own factory to trade');
    return c;
  }

  grant(amount: number): void {
    if (!this.own) return;
    this.own.command(Op.grant, Math.round(amount));
  }

  visit(save: Uint8Array, owner: string): void {
    if (!this.module) return this.note('The game engine is still loading');
    let core: Core;
    try {
      core = Core.load(this.module, save);
    } catch (e) {
      return this.note(e instanceof Error ? e.message : 'That factory could not be opened');
    }
    if (this.guest) this.guest.drop();
    else {
      this.charterBeforeVisit = store.getState().charterOpen;
      if (this.renderer && this.own) {
        const c = this.renderer.camera;
        this.ownCamera = { x: c.x, y: c.y, zoom: c.zoom };
        this.saveNow();
      }
    }
    this.guest = core;
    this.items.clear();
    this.renderer?.setMap(core.map());
    store.setState({ screen: 'game', visiting: owner, tool: null, selected: null, panel: null, charterOpen: false, hud: core.hud() });
  }

  leaveVisit(): void {
    if (!this.guest) return;
    this.guest.drop();
    this.guest = null;
    this.items.clear();
    if (this.own && this.map) {
      this.renderer?.setMap(this.map);
      if (this.ownCamera && this.renderer) Object.assign(this.renderer.camera, this.ownCamera);
      store.setState({ visiting: null, selected: null, charterOpen: this.charterBeforeVisit, hud: this.own.hud() });
    } else {
      store.setState({ visiting: null, selected: null, screen: 'title', hud: null });
    }
  }
}

export const session = new Session();
