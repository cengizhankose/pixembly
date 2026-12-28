export const SILENT = 0.0001;

export const mtof = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Moves a parameter smoothly from wherever it is now, so repeated calls never pile up or jump. */
export function glide(p: AudioParam, value: number, now: number, tau: number): void {
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.setTargetAtTime(value, now, tau);
}

/** Owns every node of one sound; all of them are disconnected once its last source has ended. */
export class Voice {
  readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: { src: AudioScheduledSourceNode; stop: number }[] = [];
  private tail: AudioScheduledSourceNode | null = null;
  private tailEnd = -Infinity;

  constructor(
    readonly ctx: BaseAudioContext,
    dest: AudioNode,
    readonly t: number,
    readonly level = 1,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(dest);
  }

  node<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }

  /** Registers, starts and stops `src`; pass `started` when the caller already started it with a buffer offset. */
  play(src: AudioScheduledSourceNode, start: number, stop: number, started = false): void {
    this.nodes.push(src);
    this.sources.push({ src, stop });
    if (!started) src.start(start);
    src.stop(stop);
    if (stop > this.tailEnd) {
      this.tailEnd = stop;
      this.tail = src;
    }
  }

  /** Keeps the voice alive until `until`, for effects with tails such as echoes. */
  hold(until: number): void {
    const keep = this.node(this.ctx.createConstantSource());
    keep.offset.value = 0;
    keep.connect(this.out);
    this.play(keep, this.t, until);
  }

  finish(onEnd?: () => void): void {
    const release = (): void => {
      for (const n of this.nodes) n.disconnect();
      this.out.disconnect();
      onEnd?.();
    };
    if (this.tail) this.tail.onended = release;
    else release();
  }

  /** Fades the voice out from `at` and ends every source shortly after. */
  cut(at: number): void {
    const end = at + 0.06;
    this.out.gain.setValueAtTime(this.level, at);
    this.out.gain.linearRampToValueAtTime(0, end - 0.01);
    for (const s of this.sources) {
      if (s.stop > end) {
        s.stop = end;
        s.src.stop(end);
      }
    }
  }
}

/** 0 -> peak -> silence; returns the time the envelope is silent. */
export function pluck(g: AudioParam, t: number, peak: number, attack: number, decay: number): number {
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.exponentialRampToValueAtTime(SILENT, t + attack + decay);
  return t + attack + decay;
}

/** 0 -> peak, held, then released; returns the time the envelope is silent. */
export function swell(g: AudioParam, t: number, peak: number, attack: number, hold: number, release: number): number {
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.setValueAtTime(peak, t + attack + hold);
  g.exponentialRampToValueAtTime(SILENT, t + attack + hold + release);
  return t + attack + hold + release;
}

export function filter(v: Voice, type: BiquadFilterType, freq: number, q: number, dest: AudioNode = v.out): BiquadFilterNode {
  const f = v.node(v.ctx.createBiquadFilter());
  f.type = type;
  f.frequency.value = Math.min(freq, v.ctx.sampleRate * 0.45);
  f.Q.value = q;
  f.connect(dest);
  return f;
}

export interface ToneOpts {
  t: number;
  freq: number;
  peak: number;
  decay: number;
  type?: OscillatorType;
  to?: number;
  glideTime?: number;
  attack?: number;
  detune?: number;
  dest?: AudioNode;
}

export function tone(v: Voice, o: ToneOpts): void {
  const osc = v.node(v.ctx.createOscillator());
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, o.t);
  if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(o.to, o.t + (o.glideTime ?? o.decay));
  if (o.detune !== undefined) osc.detune.value = o.detune;
  const g = v.node(v.ctx.createGain());
  const end = pluck(g.gain, o.t, o.peak, o.attack ?? 0.003, o.decay);
  osc.connect(g).connect(o.dest ?? v.out);
  v.play(osc, o.t, end + 0.02);
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}

export interface NoiseOpts {
  t: number;
  peak: number;
  decay: number;
  filter: BiquadFilterType;
  freq: number;
  to?: number;
  q?: number;
  attack?: number;
  dest?: AudioNode;
}

export function noise(v: Voice, o: NoiseOpts): void {
  const src = v.node(v.ctx.createBufferSource());
  src.buffer = noiseBuffer(v.ctx);
  const g = v.node(v.ctx.createGain());
  const f = filter(v, o.filter, o.freq, o.q ?? 0.7, g);
  if (o.to !== undefined) {
    f.frequency.setValueAtTime(f.frequency.value, o.t);
    f.frequency.exponentialRampToValueAtTime(o.to, o.t + (o.attack ?? 0.002) + o.decay);
  }
  g.connect(o.dest ?? v.out);
  const end = pluck(g.gain, o.t, o.peak, o.attack ?? 0.002, o.decay);
  src.connect(f);
  src.loop = true;
  src.start(o.t, Math.random() * 1.5);
  v.play(src, o.t, end + 0.02, true);
}

// Instruments shared by sound effects and music.

const BELL_PARTIALS = [
  [1, 1, 1],
  [2.01, 0.45, 0.6],
  [3.02, 0.25, 0.4],
  [4.17, 0.16, 0.28],
  [5.43, 0.1, 0.2],
] as const;

export function bell(v: Voice, midi: number, t: number, peak: number, decay: number, dest?: AudioNode): void {
  const f = mtof(midi);
  for (const [ratio, amp, dk] of BELL_PARTIALS) {
    if (f * ratio > v.ctx.sampleRate * 0.4) continue;
    tone(v, { t, freq: f * ratio, peak: peak * amp, decay: decay * dk, attack: 0.002, dest });
  }
}

export function musicBox(v: Voice, midi: number, t: number, peak: number, dest?: AudioNode): void {
  const f = mtof(midi);
  const decay = Math.max(0.6, Math.min(1.9, 1.9 - (midi - 72) * 0.04));
  tone(v, { t, freq: f, peak, decay, attack: 0.002, dest });
  tone(v, { t, freq: f * 2, peak: peak * 0.16, decay: decay * 0.45, attack: 0.002, dest });
  tone(v, { t, freq: f * 3, peak: peak * 0.05, decay: decay * 0.2, attack: 0.002, dest });
}

export function reed(v: Voice, midi: number, t: number, dur: number, peak: number, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  const g = v.node(v.ctx.createGain());
  const lp = filter(v, 'lowpass', Math.min(f * 4, 2400), 0.6, g);
  g.connect(dest);
  const attack = Math.min(0.18, dur * 0.4);
  const end = swell(g.gain, t, peak, attack, Math.max(0, dur - attack), 0.35);
  for (const [type, detune, amp] of [
    ['square', -5, 0.6],
    ['square', 5, 0.6],
    ['sawtooth', 1200, 0.25],
  ] as const) {
    const osc = v.node(v.ctx.createOscillator());
    osc.type = type;
    osc.frequency.value = f;
    osc.detune.value = detune;
    const a = v.node(v.ctx.createGain());
    a.gain.value = amp;
    osc.connect(a).connect(lp);
    v.play(osc, t, end + 0.02);
  }
}

export function pluckBass(v: Voice, midi: number, t: number, dur: number, peak: number, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  const lp = filter(v, 'lowpass', f * 6, 0.8, dest);
  const decay = Math.max(0.35, Math.min(dur, 1.3));
  tone(v, { t, freq: f, type: 'triangle', peak, decay, attack: 0.006, dest: lp });
  tone(v, { t, freq: f * 2, peak: peak * 0.25, decay: decay * 0.4, attack: 0.004, dest: lp });
}

export function brass(v: Voice, midi: number, t: number, dur: number, peak: number, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  const g = v.node(v.ctx.createGain());
  g.connect(dest);
  const lp = filter(v, 'lowpass', f * 1.5, 1.2, g);
  lp.frequency.setValueAtTime(f * 1.5, t);
  lp.frequency.linearRampToValueAtTime(Math.min(f * 6, 7000), t + 0.05);
  lp.frequency.exponentialRampToValueAtTime(Math.min(f * 3.5, 5000), t + 0.25);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.04);
  g.gain.linearRampToValueAtTime(peak * 0.75, t + 0.2);
  g.gain.setValueAtTime(peak * 0.75, t + Math.max(0.2, dur));
  const end = t + Math.max(0.2, dur) + 0.2;
  g.gain.exponentialRampToValueAtTime(SILENT, end);
  for (const detune of [-7, 7]) {
    const osc = v.node(v.ctx.createOscillator());
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    osc.detune.value = detune;
    osc.connect(lp);
    v.play(osc, t, end + 0.02);
  }
}

export function timpani(v: Voice, t: number, peak: number, midi = 41): void {
  const f = mtof(midi);
  tone(v, { t, freq: f * 1.5, to: f, glideTime: 0.12, peak, decay: 0.7, attack: 0.004 });
  noise(v, { t, peak: peak * 0.5, decay: 0.15, filter: 'lowpass', freq: 260 });
}
