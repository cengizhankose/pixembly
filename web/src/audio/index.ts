import { Ambience } from './ambience';
import { VoiceLimiter } from './limiter';
import { MusicPlayer } from './player';
import { RECIPES, type Sound } from './sounds';
import { glide, Voice } from './synth';

export type { Sound } from './sounds';

const MAX_EFFECT_VOICES = 24;
const MUSIC_LEVEL = 0.55;
const AMBIENCE_LEVEL = 0.6;
const TICK_MS = 200;

interface Bus {
  master: GainNode;
  effects: GainNode;
  music: GainNode;
  duck: GainNode;
  ambience: Ambience;
  player: MusicPlayer;
}

function audioContextCtor(): typeof AudioContext | undefined {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return g.AudioContext ?? g.webkitAudioContext;
}

function buildBus(ctx: AudioContext): Bus {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);

  const master = ctx.createGain();
  master.connect(limiter);
  const effects = ctx.createGain();
  effects.connect(master);
  const ambienceGain = ctx.createGain();
  ambienceGain.gain.value = AMBIENCE_LEVEL;
  ambienceGain.connect(effects);

  const music = ctx.createGain();
  const duck = ctx.createGain();
  music.connect(duck).connect(master);
  // A small dark room for the music only.
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.36;
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 2200;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;
  duck.connect(delay).connect(damp).connect(feedback).connect(delay);
  damp.connect(wet).connect(master);

  return { master, effects, music, duck, ambience: new Ambience(ctx, ambienceGain), player: new MusicPlayer(ctx, music) };
}

/** Every method is a no-op until `unlock()` succeeds, and forever where WebAudio is missing. */
export class Audio {
  private ctx: AudioContext | null = null;
  private bus: Bus | null = null;
  private volumes = { master: 0.8, music: 0.6, effects: 0.8 };
  private musicOn = false;
  private hidden = false;
  private readonly limiter = new VoiceLimiter<Sound>(RECIPES, MAX_EFFECT_VOICES);

  unlock(): void {
    if (this.ctx) {
      if (!this.hidden && this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
      return;
    }
    const Ctor = audioContextCtor();
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.ctx = ctx;
    this.bus = buildBus(ctx);
    this.applyVolumes(0);
    if (!this.hidden) ctx.resume().catch(() => undefined);
    // The context lives for the whole page, so the scheduler tick is never cleared.
    setInterval(() => this.tick(), TICK_MS);
    if (this.musicOn) this.bus.player.start(ctx.currentTime);
  }

  play(s: Sound): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || ctx.state !== 'running') return;
    const recipe = RECIPES[s];
    const now = ctx.currentTime;
    if (!this.limiter.tryStart(s, now, recipe.duration, recipe.important)) return;
    const v = new Voice(ctx, bus.effects, now + 0.005, recipe.level ?? 1);
    recipe.play(v, Math.random);
    v.finish();
    if (recipe.duck !== undefined) {
      const g = bus.duck.gain;
      glide(g, 0.35, now, 0.08);
      g.setTargetAtTime(1, now + recipe.duck, 0.6);
    }
  }

  ambience(machines: number, belts: number): void {
    this.bus?.ambience.set(machines, belts);
  }

  music(on: boolean): void {
    if (on === this.musicOn) return;
    this.musicOn = on;
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    if (on) this.bus.player.start(ctx.currentTime);
    else this.bus.player.stop(ctx.currentTime);
  }

  setVolumes(v: { master: number; music: number; effects: number }): void {
    const clamp = (x: number): number => Math.min(1, Math.max(0, x));
    this.volumes = { master: clamp(v.master), music: clamp(v.music), effects: clamp(v.effects) };
    this.applyVolumes(0.05);
  }

  suspend(): void {
    this.hidden = true;
    this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    this.hidden = false;
    const ctx = this.ctx;
    if (!ctx) return;
    ctx
      .resume()
      .then(() => this.tick())
      .catch(() => undefined);
  }

  private applyVolumes(tau: number): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    // Squared so the sliders feel even to the ear.
    const set = (p: AudioParam, x: number, scale = 1): void => {
      if (tau === 0) p.value = x * x * scale;
      else glide(p, x * x * scale, now, tau);
    };
    set(bus.master.gain, this.volumes.master);
    set(bus.effects.gain, this.volumes.effects);
    set(bus.music.gain, this.volumes.music, MUSIC_LEVEL);
  }

  private tick(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    bus.ambience.update(now);
    bus.player.schedule(now);
  }
}
