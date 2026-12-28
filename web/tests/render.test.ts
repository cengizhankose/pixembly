import { describe, expect, test } from 'bun:test';
import { buildAtlas } from '../src/render/atlas';
import { Camera } from '../src/render/camera';
import { ICON, ROLE_CHARS, SHAPES, SHAPE_NAMES } from '../src/render/shapes';

describe('item templates', () => {
  test('there is one template per documented shape', () => {
    expect(SHAPES.length).toBe(32);
    expect(SHAPE_NAMES.length).toBe(32);
  });

  test('every template is 12x12 with only palette characters', () => {
    for (const [i, rows] of SHAPES.entries()) {
      expect(rows.length, SHAPE_NAMES[i]).toBe(ICON);
      for (const row of rows) {
        expect(row.length, SHAPE_NAMES[i]).toBe(ICON);
        for (const ch of row) expect(ROLE_CHARS.includes(ch), `${SHAPE_NAMES[i]}: '${ch}'`).toBe(true);
      }
      expect(rows.join('').replaceAll('.', '').length, SHAPE_NAMES[i]).toBeGreaterThan(12);
    }
  });

  test('every template is distinct', () => {
    const seen = new Map<string, string>();
    for (const [i, rows] of SHAPES.entries()) {
      const key = rows.join('\n');
      expect(seen.get(key), SHAPE_NAMES[i]).toBeUndefined();
      seen.set(key, SHAPE_NAMES[i] ?? String(i));
    }
  });
});

describe('atlas', () => {
  test('paints without a DOM and fits', () => {
    const atlas = buildAtlas();
    expect(atlas.hi.item.length).toBe(32);
    expect(atlas.pixels.data.some((v) => v !== 0)).toBe(true);
  });
});

describe('Camera', () => {
  const camera = (): Camera => {
    const c = new Camera(1280, 720);
    c.x = 100.25;
    c.y = 57.5;
    c.zoom = 37;
    return c;
  };

  test('screenToTile inverts tileToScreen', () => {
    const c = camera();
    for (const [x, y] of [
      [0, 0],
      [100.25, 57.5],
      [12.75, 200.125],
      [255, 255],
    ] as const) {
      const s = c.tileToScreen(x, y);
      const t = c.screenToTile(s.x, s.y);
      expect(t.x).toBeCloseTo(x, 9);
      expect(t.y).toBeCloseTo(y, 9);
    }
    expect(c.tileToScreen(c.x, c.y)).toEqual({ x: 640, y: 360 });
  });

  test('zoomAt keeps the point under the cursor fixed', () => {
    for (const factor of [1.25, 0.8, 3, 0.1, 10]) {
      const c = camera();
      const px = 913;
      const py = 141;
      const before = c.screenToTile(px, py);
      c.zoomAt(px, py, factor);
      const after = c.screenToTile(px, py);
      expect(after.x).toBeCloseTo(before.x, 9);
      expect(after.y).toBeCloseTo(before.y, 9);
      expect(c.zoom).toBeGreaterThanOrEqual(12);
      expect(c.zoom).toBeLessThanOrEqual(96);
    }
  });
});
