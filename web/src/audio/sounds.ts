import type { Limit } from './limiter';
import { bell, brass, filter, mtof, musicBox, noise, reed, timpani, tone, type Voice } from './synth';

export const SOUNDS = [
  'place',
  'remove',
  'rotate',
  'error',
  'click',
  'invention',
  'patent',
  'rivalPatent',
  'charter',
  'contract',
  'sale',
  'win',
  'lose',
] as const;
export type Sound = (typeof SOUNDS)[number];

export interface Recipe extends Limit {
  /** Seconds the sound rings; used for voice counting. */
  duration: number;
  /** Bypasses the shared voice cap. */
  important?: boolean;
  /** Seconds the music is dipped for while the sound plays. */
  duck?: number;
  /** Voice gain, 1 when omitted. */
  level?: number;
  play(v: Voice, rnd: () => number): void;
}

/** Note list for brass and bell phrases: [start, duration, midi]. */
type Phrase = readonly (readonly [number, number, number])[];

const playBrass = (v: Voice, phrase: Phrase, peak: number): void => {
  for (const [at, dur, midi] of phrase) brass(v, midi, v.t + at, dur, peak);
};

/** F major arpeggio up to a bell; rivals hear it in D minor, darker and further away. */
function inventionMotif(v: Voice, notes: readonly number[], top: number, bellMidi: number, dest: AudioNode): void {
  const lp = filter(v, 'lowpass', 3200, 0.7, dest);
  notes.forEach((midi, i) => {
    const t = v.t + i * 0.075;
    const f = mtof(midi);
    tone(v, { t, freq: f, type: 'square', peak: 0.07, decay: 0.22, dest: lp });
    tone(v, { t, freq: f, type: 'triangle', peak: 0.14, decay: 0.3, dest });
  });
  const t = v.t + notes.length * 0.075 + 0.02;
  const f = mtof(top);
  tone(v, { t, freq: f, type: 'square', peak: 0.06, decay: 0.6, dest: lp });
  tone(v, { t, freq: f, type: 'triangle', peak: 0.16, decay: 0.7, dest });
  bell(v, bellMidi, t + 0.04, 0.12, 1.2, dest);
}

export const RECIPES: Readonly<Record<Sound, Recipe>> = {
  place: {
    duration: 0.18,
    minGap: 0.03,
    maxVoices: 4,
    play(v, rnd) {
      const p = 1 + (rnd() - 0.5) * 0.12;
      const t = v.t;
      tone(v, { t, freq: 150 * p, to: 55 * p, glideTime: 0.09, peak: 0.5, decay: 0.14 });
      tone(v, { t, freq: 420 * p, to: 300 * p, type: 'square', peak: 0.05, decay: 0.04, dest: filter(v, 'lowpass', 1600, 0.7) });
      noise(v, { t, peak: 0.16, decay: 0.03, filter: 'bandpass', freq: 2400 * p, q: 1.5 });
      noise(v, { t, peak: 0.22, decay: 0.06, filter: 'lowpass', freq: 500 });
    },
  },
  remove: {
    duration: 0.38,
    minGap: 0.05,
    maxVoices: 3,
    play(v, rnd) {
      const p = 1 + (rnd() - 0.5) * 0.1;
      const lp = filter(v, 'lowpass', 2000, 0.7);
      for (let i = 0; i < 4; i++) {
        const t = v.t + i * 0.055;
        noise(v, { t, peak: 0.14, decay: 0.025, filter: 'bandpass', freq: (1500 + i * 350) * p, q: 4 });
        tone(v, { t, freq: (900 + i * 120) * p, type: 'square', peak: 0.03, decay: 0.012, dest: lp });
      }
      const t = v.t + 0.26;
      tone(v, { t, freq: 260 * p, to: 980 * p, glideTime: 0.05, peak: 0.32, decay: 0.09 });
      noise(v, { t, peak: 0.07, decay: 0.02, filter: 'highpass', freq: 3000 });
    },
  },
  rotate: {
    duration: 0.12,
    minGap: 0.04,
    maxVoices: 3,
    play(v, rnd) {
      const p = 1 + (rnd() - 0.5) * 0.08;
      noise(v, { t: v.t, peak: 0.12, decay: 0.02, filter: 'bandpass', freq: 2800 * p, q: 3 });
      noise(v, { t: v.t + 0.04, peak: 0.1, decay: 0.02, filter: 'bandpass', freq: 3200 * p, q: 3 });
      tone(v, { t: v.t + 0.02, freq: 660 * p, to: 740 * p, type: 'triangle', peak: 0.08, decay: 0.05 });
    },
  },
  error: {
    duration: 0.2,
    minGap: 0.18,
    maxVoices: 1,
    play(v) {
      const lp = filter(v, 'lowpass', 520, 0.7);
      for (const freq of [98, 103.5]) {
        tone(v, { t: v.t, freq, type: 'square', peak: 0.11, attack: 0.012, decay: 0.16, dest: lp });
      }
      tone(v, { t: v.t, freq: 98, peak: 0.12, attack: 0.012, decay: 0.16 });
    },
  },
  click: {
    duration: 0.05,
    minGap: 0.03,
    maxVoices: 3,
    play(v) {
      tone(v, { t: v.t, freq: 1320, type: 'triangle', peak: 0.1, decay: 0.035 });
      noise(v, { t: v.t, peak: 0.04, decay: 0.01, filter: 'bandpass', freq: 5000, q: 1 });
    },
  },
  invention: {
    duration: 1.5,
    minGap: 0.25,
    maxVoices: 2,
    important: true,
    play(v) {
      inventionMotif(v, [77, 81, 84, 89], 93, 96, v.out);
    },
  },
  patent: {
    duration: 1.8,
    minGap: 0.4,
    maxVoices: 1,
    important: true,
    play(v) {
      const t = v.t;
      noise(v, { t, peak: 0.45, decay: 0.12, filter: 'lowpass', freq: 350, to: 120 });
      tone(v, { t, freq: 110, to: 45, glideTime: 0.1, peak: 0.45, decay: 0.14 });
      noise(v, { t: t + 0.005, peak: 0.18, decay: 0.04, filter: 'bandpass', freq: 1200, q: 0.8 });
      bell(v, 89, t + 0.2, 0.14, 1.2);
      bell(v, 96, t + 0.32, 0.1, 1.4);
    },
  },
  rivalPatent: {
    duration: 2.2,
    minGap: 0.6,
    maxVoices: 1,
    important: true,
    level: 0.55,
    play(v) {
      const echo = v.node(v.ctx.createDelay(1));
      echo.delayTime.value = 0.23;
      const fb = v.node(v.ctx.createGain());
      fb.gain.value = 0.35;
      const dry = filter(v, 'lowpass', 1400, 0.5);
      dry.connect(echo).connect(fb).connect(echo);
      echo.connect(v.out);
      inventionMotif(v, [74, 77, 81, 86], 89, 93, dry);
      v.hold(v.t + 2.2);
    },
  },
  charter: {
    duration: 2.1,
    minGap: 1,
    maxVoices: 1,
    important: true,
    duck: 2.1,
    play(v) {
      timpani(v, v.t, 0.35);
      playBrass(v, [[0, 0.14, 72], [0.18, 0.14, 72], [0.36, 0.3, 77], [0.72, 0.2, 81], [0.96, 0.85, 84]], 0.1);
      playBrass(v, [[0.96, 0.85, 65], [0.96, 0.85, 69], [0.96, 0.85, 72]], 0.06);
      timpani(v, v.t + 0.96, 0.25);
      bell(v, 96, v.t + 0.96, 0.07, 1.1);
    },
  },
  contract: {
    duration: 0.9,
    minGap: 0.4,
    maxVoices: 1,
    play(v) {
      [0, 0.07, 0.15].forEach((at, i) => {
        noise(v, { t: v.t + at, peak: 0.06, decay: 0.05, filter: 'bandpass', freq: 3200 + i * 500, q: 2 });
      });
      musicBox(v, 84, v.t + 0.28, 0.16);
      musicBox(v, 89, v.t + 0.4, 0.16);
    },
  },
  sale: {
    duration: 0.32,
    minGap: 0.085,
    maxVoices: 3,
    play(v, rnd) {
      const p = 1 + (rnd() - 0.5) * 0.04;
      const lp = filter(v, 'lowpass', 4000, 0.5);
      tone(v, { t: v.t, freq: 988 * p, peak: 0.1, decay: 0.06, dest: lp });
      tone(v, { t: v.t + 0.06, freq: 1319 * p, peak: 0.09, decay: 0.22, dest: lp });
      tone(v, { t: v.t + 0.06, freq: 2638 * p, peak: 0.02, decay: 0.1, dest: lp });
    },
  },
  win: {
    duration: 6.2,
    minGap: 3,
    maxVoices: 1,
    important: true,
    duck: 6.2,
    play(v) {
      for (let i = 0; i < 10; i++) timpani(v, v.t + i * 0.06, 0.08 + i * 0.025);
      playBrass(
        v,
        [
          [0.6, 0.15, 72], [0.78, 0.15, 72], [0.96, 0.15, 72], [1.14, 0.5, 77],
          [1.7, 0.25, 76], [1.98, 0.25, 77], [2.26, 0.6, 81],
          [2.95, 0.25, 79], [3.23, 0.25, 81], [3.51, 0.4, 84],
          [4.0, 1.6, 89],
        ],
        0.1,
      );
      playBrass(
        v,
        [
          [1.14, 0.5, 65], [1.14, 0.5, 69],
          [2.26, 0.6, 69], [2.26, 0.6, 72],
          [3.51, 0.4, 67], [3.51, 0.4, 72], [3.51, 0.4, 76],
          [4.0, 1.6, 65], [4.0, 1.6, 69], [4.0, 1.6, 72], [4.0, 1.6, 77],
        ],
        0.05,
      );
      for (const at of [1.14, 2.26, 3.51, 4.0]) timpani(v, v.t + at, 0.3);
      [89, 93, 96, 101].forEach((midi, i) => bell(v, midi, v.t + 4.0 + i * 0.12, 0.08, 1.6));
    },
  },
  lose: {
    duration: 2.8,
    minGap: 3,
    maxVoices: 1,
    important: true,
    duck: 2.8,
    play(v) {
      [[0, 81], [0.3, 79], [0.6, 77], [1.0, 74], [1.3, 77], [1.55, 81]].forEach(([at = 0, midi = 77]) => {
        musicBox(v, midi, v.t + at, 0.15);
      });
      for (const midi of [65, 69, 72]) reed(v, midi, v.t + 1.0, 1.2, 0.05);
    },
  },
};
