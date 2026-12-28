import { SECONDS_PER_BEAT } from './music';
import { glide, noise, noiseBuffer, tone, Voice } from './synth';

export interface AmbienceLevels {
  hum: number;
  /** Hz of the roller wobble on the hum. */
  rollers: number;
  hiss: number;
  thud: number;
  /** Seconds between press thuds, Infinity when no machine is visible. */
  thudPeriod: number;
}

/** Saturating curves: a few machines are audible, hundreds never get loud. */
export function ambienceLevels(machines: number, belts: number): AmbienceLevels {
  const m = 1 - Math.exp(-Math.max(0, machines) / 25);
  const b = 1 - Math.exp(-Math.max(0, belts) / 60);
  return {
    hum: 0.06 * b,
    rollers: 0.6 + 2.4 * b,
    hiss: 0.022 * m,
    thud: m < 0.02 ? 0 : 0.11 * (0.4 + 0.6 * m),
    thudPeriod: m < 0.02 ? Infinity : SECONDS_PER_BEAT * (4 - 2.5 * m),
  };
}

const SMOOTHING = 1.5; // seconds for the counts to settle

/** Continuous factory bed. Lives as long as its AudioContext; levels glide, thuds are scheduled ahead. */
export class Ambience {
  private readonly humGain: GainNode;
  private readonly rollerLfo: OscillatorNode;
  private readonly rollerDepth: GainNode;
  private readonly hissGain: GainNode;
  private readonly hissDepth: GainNode;
  private target = { machines: 0, belts: 0 };
  private smooth = { machines: 0, belts: 0 };
  private lastUpdate = -1;
  private nextThud = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    const now = ctx.currentTime;

    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 180;
    humFilter.Q.value = 0.5;
    humFilter.connect(this.humGain).connect(out);
    for (const freq of [55, 110.3]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(humFilter);
      osc.start(now);
    }
    this.rollerLfo = ctx.createOscillator();
    this.rollerLfo.frequency.value = 0.6;
    this.rollerDepth = ctx.createGain();
    this.rollerDepth.gain.value = 0;
    this.rollerLfo.connect(this.rollerDepth).connect(this.humGain.gain);
    this.rollerLfo.start(now);

    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0;
    const hiss = ctx.createBufferSource();
    hiss.buffer = noiseBuffer(ctx);
    hiss.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 6000;
    bp.Q.value = 0.5;
    hiss.connect(hp).connect(bp).connect(this.hissGain).connect(out);
    hiss.start(now);
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.13;
    this.hissDepth = ctx.createGain();
    this.hissDepth.gain.value = 0;
    breath.connect(this.hissDepth).connect(this.hissGain.gain);
    breath.start(now);
  }

  set(machines: number, belts: number): void {
    this.target = { machines, belts };
  }

  update(now: number): void {
    const dt = this.lastUpdate < 0 ? 0 : Math.min(2, now - this.lastUpdate);
    this.lastUpdate = now;
    const k = 1 - Math.exp(-dt / SMOOTHING);
    this.smooth.machines += (this.target.machines - this.smooth.machines) * k;
    this.smooth.belts += (this.target.belts - this.smooth.belts) * k;
    const l = ambienceLevels(this.smooth.machines, this.smooth.belts);

    glide(this.humGain.gain, l.hum, now, 0.5);
    glide(this.rollerDepth.gain, l.hum * 0.4, now, 0.5);
    glide(this.rollerLfo.frequency, l.rollers, now, 0.8);
    glide(this.hissGain.gain, l.hiss, now, 0.5);
    glide(this.hissDepth.gain, l.hiss * 0.5, now, 0.5);

    if (l.thud === 0) {
      this.nextThud = 0;
      return;
    }
    if (this.nextThud < now) this.nextThud = now + 0.1;
    while (this.nextThud < now + 0.8) {
      this.thud(this.nextThud, l.thud);
      this.nextThud += l.thudPeriod * (0.94 + Math.random() * 0.12);
    }
  }

  private thud(t: number, peak: number): void {
    const v = new Voice(this.ctx, this.out, t);
    tone(v, { t, freq: 72, to: 42, glideTime: 0.12, peak, decay: 0.25, attack: 0.004 });
    noise(v, { t, peak: peak * 0.6, decay: 0.12, filter: 'lowpass', freq: 300 });
    tone(v, { t: t + 0.01, freq: 310, type: 'triangle', peak: peak * 0.08, decay: 0.06 });
    if (Math.random() < 0.5) {
      noise(v, { t: t + 0.18, peak: peak * 0.18, attack: 0.04, decay: 0.3, filter: 'highpass', freq: 3000 });
    }
    v.finish();
  }
}
