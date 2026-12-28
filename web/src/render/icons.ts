import type { Kind } from '../core/ids';
import type { Pixels } from './pixels';
import { paintItem, paintKindIcon } from './sprites';

/** DOM icons drawn from the same templates as the world, cached as data URLs. */

const itemUrls = new Map<string, string>();
const kindUrls = new Map<number, string>();

function dataUrl(p: Pixels): string {
  const canvas = document.createElement('canvas');
  canvas.width = p.w;
  canvas.height = p.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not draw an icon: no 2D canvas');
  ctx.putImageData(new ImageData(p.data, p.w, p.h), 0, 0);
  return canvas.toDataURL('image/png');
}

/** 14x14: the 12x12 template plus its outline. */
export function itemIcon(shape: number, colors: readonly [number, number, number]): string {
  const key = `${shape}:${colors[0]}:${colors[1]}:${colors[2]}`;
  let url = itemUrls.get(key);
  if (url === undefined) {
    url = dataUrl(paintItem(shape, colors[0], colors[1], colors[2]));
    itemUrls.set(key, url);
  }
  return url;
}

/** 16x16. */
export function kindIcon(kind: Kind): string {
  let url = kindUrls.get(kind);
  if (url === undefined) {
    url = dataUrl(paintKindIcon(kind));
    kindUrls.set(kind, url);
  }
  return url;
}
