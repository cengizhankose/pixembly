import { rgb } from '../game/format';

const cache = new Map<string, string>();

const SKIN = ['#f1c7a0', '#d9a37a', '#b07850', '#8a5a3a'] as const;
const HAIR = ['#2a1d14', '#6b4426', '#b9b2a6', '#c7782e'] as const;
const OUTLINE = '#0e0f16';

/**
 * A 16x16 rival industrialist in a coat of the firm's colour: hat, hair and whiskers come from the id,
 * so the same rival always looks the same. Returns a data URL.
 */
export function portrait(id: number, color: number): string {
  const key = `${id}:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const g = c.getContext('2d');
  if (!g) return '';
  const h = (Math.imul(id + 1, 2654435761) >>> 0) ^ color;
  const pick = (n: number, shift: number) => (h >>> shift) % n;
  const px = (x: number, y: number, w: number, hgt: number, fill: string) => {
    g.fillStyle = fill;
    g.fillRect(x, y, w, hgt);
  };
  const skin = SKIN[pick(SKIN.length, 2)]!;
  const hair = HAIR[pick(HAIR.length, 5)]!;
  const coat = rgb(color);

  px(0, 0, 16, 16, '#1b1d2b');
  // Coat and collar.
  px(2, 12, 12, 4, OUTLINE);
  px(3, 12, 10, 4, coat);
  px(7, 12, 2, 4, '#e8ecf2');
  px(7, 13, 2, 2, pick(2, 9) ? '#c33a2a' : OUTLINE);
  // Head.
  px(4, 4, 8, 8, OUTLINE);
  px(5, 5, 6, 7, skin);
  px(6, 7, 1, 1, OUTLINE);
  px(9, 7, 1, 1, OUTLINE);
  // Hair at the sides.
  px(4, 5, 1, 4, hair);
  px(11, 5, 1, 4, hair);
  // Whiskers.
  switch (pick(4, 11)) {
    case 0:
      px(6, 9, 4, 1, hair);
      break;
    case 1:
      px(5, 8, 1, 4, hair);
      px(10, 8, 1, 4, hair);
      break;
    case 2:
      px(5, 9, 6, 3, hair);
      px(7, 10, 2, 1, skin);
      break;
    default:
      px(7, 10, 2, 1, '#9a4a3a');
  }
  // Hat.
  switch (pick(3, 14)) {
    case 0:
      px(5, 0, 6, 4, OUTLINE);
      px(6, 1, 4, 3, '#26283a');
      px(3, 4, 10, 1, OUTLINE);
      px(6, 3, 4, 1, coat);
      break;
    case 1:
      px(5, 2, 6, 2, OUTLINE);
      px(4, 4, 8, 1, OUTLINE);
      px(6, 2, 4, 2, '#4a3a2a');
      break;
    default:
      px(5, 4, 6, 1, hair);
  }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
