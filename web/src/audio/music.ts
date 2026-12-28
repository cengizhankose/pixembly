export const BPM = 84;
export const BEATS_PER_BAR = 4;
export const SECONDS_PER_BEAT = 60 / BPM;
export const SECONDS_PER_BAR = SECONDS_PER_BEAT * BEATS_PER_BAR;

/** F major. */
export const ROOT = 5;
const STEPS = [0, 2, 4, 5, 7, 9, 11] as const;
export const SCALE: ReadonlySet<number> = new Set(STEPS.map((s) => (s + ROOT) % 12));

export type Instrument = 'box' | 'organ' | 'bass';

export interface Note {
  /** Beats from the start of the bar. */
  beat: number;
  /** Length in beats. */
  dur: number;
  midi: number;
  instrument: Instrument;
  /** 0..1 */
  vel: number;
}

export interface Bar {
  index: number;
  /** Scale degree of the chord root, 0 = I. */
  chord: number;
  notes: Note[];
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** MIDI note of a scale degree counted from `base`, which must be a root note (F). */
export function degreeMidi(degree: number, base: number): number {
  const octave = Math.floor(degree / 7);
  return base + 12 * octave + (STEPS[degree - 7 * octave] ?? 0);
}

const pitchClass = (degree: number): number => mod((STEPS[mod(degree, 7)] ?? 0) + ROOT, 12);

/** The MIDI note of a pitch class within [low, low + 12). */
const fit = (pc: number, low: number): number => low + mod(pc - low, 12);

/** Weighted chord moves by root degree; vii is never used. */
const NEXT: readonly (readonly (readonly [number, number])[])[] = [
  [[3, 3], [5, 3], [1, 2], [4, 2], [2, 1]],
  [[4, 4], [3, 1], [5, 1]],
  [[5, 3], [3, 2], [1, 1]],
  [[0, 3], [4, 3], [1, 2], [5, 1]],
  [[0, 4], [5, 2], [3, 1]],
  [[3, 3], [1, 3], [4, 1], [2, 1]],
];

const MELODY_BASE = 77; // F5
const MELODY_LOW = -3; // C5
const MELODY_HIGH = 9; // A6
const PHRASE_BARS = 4;
const SECTION_PHRASES = 4;

interface Section {
  density: number;
  organ: boolean;
  box: boolean;
  bassPattern: number;
  lift: number;
  intensity: number;
}

/**
 * Deterministic generative score. Chords follow a weighted Markov walk shaped into 4-bar phrases; a
 * per-phrase rhythmic motif keeps the melody coherent; two slow incommensurate curves (57 and 139 bars)
 * steer density and instrumentation so the texture keeps changing for many minutes.
 */
export class MusicGen {
  private readonly rnd: () => number;
  private readonly phase1: number;
  private readonly phase2: number;
  private bar = 0;
  private phrase: number[] = [];
  private motif: number[] = [];
  private section: Section = { density: 0.4, organ: true, box: true, bassPattern: 1, lift: 0, intensity: 0.5 };
  private melody = 3;
  private lastChord = 0;

  constructor(seed: number) {
    this.rnd = mulberry32(seed);
    this.phase1 = this.rnd() * Math.PI * 2;
    this.phase2 = this.rnd() * Math.PI * 2;
  }

  nextBar(): Bar {
    const index = this.bar++;
    const inPhrase = index % PHRASE_BARS;
    const phraseIndex = Math.floor(index / PHRASE_BARS);
    if (inPhrase === 0) {
      if (phraseIndex % SECTION_PHRASES === 0) this.newSection(index);
      this.newPhrase(phraseIndex);
    }
    const chord = this.phrase[inPhrase] ?? 0;
    this.lastChord = chord;
    const s = this.section;
    const notes: Note[] = [];

    if (s.box) this.melodyBar(notes, chord, inPhrase === PHRASE_BARS - 1);
    if (s.organ) {
      for (const d of [0, 2, 4]) {
        notes.push({ beat: 0, dur: 4, midi: fit(pitchClass(chord + d), 53), instrument: 'organ', vel: 0.28 + 0.12 * s.intensity });
      }
    }
    this.bassBar(notes, chord);
    return { index, chord, notes };
  }

  private intensity(bar: number): number {
    const v = 0.5 + 0.28 * Math.sin((2 * Math.PI * bar) / 57 + this.phase1) + 0.17 * Math.sin((2 * Math.PI * bar) / 139 + this.phase2);
    return Math.min(1, Math.max(0, v));
  }

  private newSection(bar: number): void {
    const r = this.rnd;
    const intensity = this.intensity(bar);
    const box = !(intensity < 0.3 && r() < 0.5);
    this.section = {
      intensity,
      density: Math.min(0.85, Math.max(0.15, 0.2 + 0.55 * intensity + (r() - 0.5) * 0.2)),
      box,
      organ: !box || r() < 0.55 + 0.3 * intensity,
      bassPattern: intensity < 0.3 ? 0 : 1 + Math.floor(r() * 3),
      lift: r() < 0.3 ? 2 : 0,
    };
    this.motif = this.makeMotif();
  }

  private newPhrase(phraseIndex: number): void {
    const prev = this.lastChord;
    const first = prev === 4 || phraseIndex === 0 ? 0 : this.move(prev);
    const second = this.move(first);
    const third = this.move(second);
    const cadence = phraseIndex % 2 === 1 ? 4 : this.moveAmong(third, [3, 5, 1]);
    this.phrase = [first, second, third, cadence];
    if (phraseIndex % SECTION_PHRASES !== 0 && this.rnd() < 0.45) this.motif = this.makeMotif();
  }

  private move(from: number): number {
    return this.pick(NEXT[from] ?? NEXT[0] ?? []);
  }

  private moveAmong(from: number, allowed: readonly number[]): number {
    const options = (NEXT[from] ?? []).filter(([d]) => allowed.includes(d));
    return options.length > 0 ? this.pick(options) : (allowed[0] ?? 0);
  }

  private pick(options: readonly (readonly [number, number])[]): number {
    let total = 0;
    for (const [, w] of options) total += w;
    let x = this.rnd() * total;
    for (const [d, w] of options) {
      x -= w;
      if (x < 0) return d;
    }
    return options[options.length - 1]?.[0] ?? 0;
  }

  /** Onsets in eighth notes, 0..7. */
  private makeMotif(): number[] {
    const d = this.section.density;
    const onsets = [0];
    for (let p = 1; p < 8; p++) {
      const strong = p % 2 === 0;
      if (onsets.length < 6 && this.rnd() < (strong ? d : d * 0.45)) onsets.push(p);
    }
    return onsets;
  }

  private melodyBar(notes: Note[], chord: number, cadence: boolean): void {
    const r = this.rnd;
    let onsets: number[];
    if (cadence) {
      onsets = r() < 0.5 ? [0, 4] : [0];
    } else {
      onsets = this.motif.filter((p) => p === 0 || p % 2 === 0 || r() > 0.12);
      for (let p = 1; p < 8; p += 2) if (!onsets.includes(p) && r() < 0.04) onsets.push(p);
      onsets.sort((a, b) => a - b);
    }
    const center = 3 + this.section.lift;
    for (let i = 0; i < onsets.length; i++) {
      const p = onsets[i] ?? 0;
      if (p % 4 === 0) {
        this.melody = this.nearestChordTone(chord, this.melody + Math.sign(center - this.melody));
      } else {
        const toward = Math.sign(center - this.melody) || (r() < 0.5 ? 1 : -1);
        const dir = r() < 0.6 ? toward : -toward;
        this.melody += dir * (r() < 0.15 ? 2 : 1);
      }
      this.melody = Math.min(MELODY_HIGH, Math.max(MELODY_LOW, this.melody));
      const next = onsets[i + 1] ?? 8;
      notes.push({
        beat: p / 2,
        dur: Math.max(0.5, (next - p) / 2),
        midi: degreeMidi(this.melody, MELODY_BASE),
        instrument: 'box',
        vel: (p % 4 === 0 ? 0.7 : 0.5) + r() * 0.15,
      });
    }
  }

  private nearestChordTone(chord: number, target: number): number {
    let best = target;
    let bestDist = Infinity;
    for (let d = MELODY_LOW; d <= MELODY_HIGH; d++) {
      if (mod(d - chord, 7) % 2 !== 0 || mod(d - chord, 7) > 4) continue;
      const dist = Math.abs(d - target) + this.rnd() * 0.5;
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  private bassBar(notes: Note[], chord: number): void {
    const root = fit(pitchClass(chord), 36);
    const fifth = fit(pitchClass(chord + 4), 43);
    const third = fit(pitchClass(chord + 2), 40);
    const n = (beat: number, dur: number, midi: number, vel: number): void => {
      notes.push({ beat, dur, midi, instrument: 'bass', vel });
    };
    switch (this.section.bassPattern) {
      case 0:
        n(0, 3.5, root, 0.55);
        break;
      case 1:
        n(0, 1.5, root, 0.6);
        n(2, 1.5, fifth, 0.5);
        break;
      case 2:
        n(0, 1, root, 0.6);
        n(1.5, 0.5, root, 0.4);
        n(2, 1, fifth, 0.5);
        n(3, 1, third, 0.45);
        break;
      default:
        n(0, 1, root, 0.6);
        n(1, 1, fifth, 0.45);
        n(2, 1, third, 0.5);
        n(3, 1, fifth, 0.45);
    }
  }
}
