import { MusicGen, SECONDS_PER_BAR, SECONDS_PER_BEAT } from './music';
import { musicBox, pluckBass, reed, Voice } from './synth';

/** Seconds of music kept scheduled on the AudioContext clock, so main-thread stalls do not cause gaps. */
const LOOKAHEAD = 2;

/** Plays MusicGen bars, one Voice per bar, all routed through a per-run gain that fades on stop. */
export class MusicPlayer {
  private readonly gen = new MusicGen((Math.random() * 2 ** 32) >>> 0);
  private run: GainNode | null = null;
  private next = 0;
  private readonly live = new Set<Voice>();

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {}

  start(now: number): void {
    if (this.run) return;
    const run = this.ctx.createGain();
    run.gain.setValueAtTime(0, now);
    run.gain.linearRampToValueAtTime(1, now + 1.5);
    run.connect(this.out);
    this.run = run;
    this.next = now + 0.15;
    this.schedule(now);
  }

  stop(now: number): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.gain.cancelScheduledValues(now);
    run.gain.setValueAtTime(run.gain.value, now);
    run.gain.linearRampToValueAtTime(0, now + 0.5);
    for (const v of this.live) v.cut(now + 0.5);
    const keeper = new Voice(this.ctx, run, now, 0);
    keeper.hold(now + 0.6);
    keeper.finish(() => run.disconnect());
  }

  schedule(now: number): void {
    if (!this.run) return;
    if (this.next < now + 0.05) this.next = now + 0.1;
    while (this.next < now + LOOKAHEAD) {
      this.renderBar(this.run, this.next);
      this.next += SECONDS_PER_BAR;
    }
  }

  private renderBar(run: GainNode, t0: number): void {
    const v = new Voice(this.ctx, run, t0);
    for (const n of this.gen.nextBar().notes) {
      const t = t0 + n.beat * SECONDS_PER_BEAT;
      const dur = n.dur * SECONDS_PER_BEAT;
      switch (n.instrument) {
        case 'box':
          musicBox(v, n.midi, t + Math.random() * 0.012, 0.11 * n.vel);
          break;
        case 'organ':
          reed(v, n.midi, t, dur, 0.035 * n.vel);
          break;
        case 'bass':
          pluckBass(v, n.midi, t, dur, 0.2 * n.vel);
          break;
      }
    }
    this.live.add(v);
    v.finish(() => this.live.delete(v));
  }
}
