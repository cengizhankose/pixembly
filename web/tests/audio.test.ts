import { describe, expect, test } from 'bun:test';
import { Audio } from '../src/audio';
import { VoiceLimiter } from '../src/audio/limiter';
import { BEATS_PER_BAR, MusicGen, SCALE } from '../src/audio/music';
import { RECIPES, SOUNDS } from '../src/audio/sounds';

describe('VoiceLimiter', () => {
  const limits = { a: { minGap: 0.1, maxVoices: 2 }, b: { minGap: 0, maxVoices: 10 } };

  test('enforces the minimum gap per sound', () => {
    const l = new VoiceLimiter(limits, 100);
    expect(l.tryStart('a', 0, 0.05)).toBe(true);
    expect(l.tryStart('a', 0.05, 0.05)).toBe(false);
    expect(l.tryStart('a', 0.1, 0.05)).toBe(true);
  });

  test('caps concurrent voices of one sound and frees them when they end', () => {
    const l = new VoiceLimiter(limits, 100);
    expect(l.tryStart('a', 0, 1)).toBe(true);
    expect(l.tryStart('a', 0.2, 1)).toBe(true);
    expect(l.tryStart('a', 0.4, 1)).toBe(false);
    expect(l.tryStart('a', 1.05, 1)).toBe(true);
  });

  test('caps the shared total unless the sound is exempt', () => {
    const l = new VoiceLimiter(limits, 3);
    for (let i = 0; i < 3; i++) expect(l.tryStart('b', 0, 1)).toBe(true);
    expect(l.tryStart('b', 0, 1)).toBe(false);
    expect(l.tryStart('a', 0, 1, true)).toBe(true);
    expect(l.active(0.5)).toBe(4);
    expect(l.active(1.5)).toBe(0);
  });

  test('a thousand events per second start only a handful of voices', () => {
    const l = new VoiceLimiter(RECIPES, 24);
    let started = 0;
    for (let i = 0; i < 1000; i++) if (l.tryStart('sale', i / 1000, RECIPES.sale.duration)) started++;
    expect(started).toBeLessThanOrEqual(Math.ceil(1 / RECIPES.sale.minGap));
    expect(started).toBeGreaterThan(0);
  });
});

describe('sounds', () => {
  test('every Sound has a recipe', () => {
    expect(SOUNDS.length).toBe(13);
    for (const s of SOUNDS) {
      const r = RECIPES[s];
      expect(typeof r.play).toBe('function');
      expect(r.duration).toBeGreaterThan(0);
      expect(r.maxVoices).toBeGreaterThan(0);
    }
    expect(Object.keys(RECIPES).sort()).toEqual([...SOUNDS].sort());
  });

  test('fanfares have their intended lengths', () => {
    expect(RECIPES.charter.duration).toBeCloseTo(2, 0);
    expect(RECIPES.win.duration).toBeCloseTo(6, 0);
  });

  test('Audio is a harmless no-op without AudioContext', () => {
    const a = new Audio();
    expect(() => {
      a.play('place');
      a.ambience(10, 20);
      a.music(true);
      a.setVolumes({ master: 1, music: 1, effects: 1 });
      a.unlock();
      a.unlock();
      a.play('win');
      a.suspend();
      a.resume();
      a.music(false);
    }).not.toThrow();
  });
});
describe('MusicGen', () => {
  const bars = (seed: number, n: number) => {
    const gen = new MusicGen(seed);
    return Array.from({ length: n }, () => gen.nextBar());
  };

  test('stays in its scale and within the bar', () => {
    for (const seed of [1, 42, 0xdeadbeef]) {
      for (const bar of bars(seed, 600)) {
        for (const n of bar.notes) {
          expect(SCALE.has(n.midi % 12)).toBe(true);
          expect(n.beat).toBeGreaterThanOrEqual(0);
          expect(n.beat).toBeLessThan(BEATS_PER_BAR);
          expect(n.dur).toBeGreaterThan(0);
          expect(n.vel).toBeGreaterThan(0);
          expect(n.vel).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('is deterministic for a seed', () => {
    expect(bars(7, 200)).toEqual(bars(7, 200));
    expect(bars(7, 200)).not.toEqual(bars(8, 200));
  });

  test('varies over several minutes instead of looping', () => {
    const shape = bars(3, 256).map((b) => b.notes.map((n) => `${n.instrument}${n.midi}@${n.beat}`).join(','));
    for (const period of [16, 32, 64]) {
      const repeats = shape.slice(period).filter((s, i) => s === shape[i]).length;
      expect(repeats / (shape.length - period)).toBeLessThan(0.5);
    }
  });
});
