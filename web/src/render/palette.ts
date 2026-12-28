/** Colours of the Pixembly look (the logo): dark navy grid, blue and orange, grey metal. `0xRRGGBB`. */

export const OUTLINE = 0x0e0f16;

export const NAVY = {
  cell: 0x21243a,
  cellAlt: 0x1e2135,
  cellLight: 0x262a41,
  line: 0x13151f,
  speck: 0x2b2f47,
} as const;

export const BLUE = { main: 0x2f8fe0, light: 0x5cc8ff, dark: 0x1f5fb0, deep: 0x163f7a } as const;
export const ORANGE = { main: 0xf08a24, light: 0xffb347, dark: 0xa8541a, deep: 0x6e3410 } as const;
export const METAL = {
  main: 0x8a96a8,
  light: 0xb8c2cc,
  dark: 0x5a6474,
  shine: 0xe2e8ef,
  shadow: 0x3a404e,
  deep: 0x2a2e3a,
} as const;

export const LAMP = { idle: 0x6a7284, working: 0x3ad06a, blocked: 0xff4a3a, fuel: 0xffc22e } as const;
export const FLAME = { core: 0xfff1a8, mid: 0xffb347, edge: 0xe04a2a } as const;
export const ARROW = 0xffd23f;
export const GLASS = { main: 0x7fd4f0, light: 0xc8f2ff, dark: 0x3f8fb8, frame: 0xe8eef4 } as const;
export const WOOD = { main: 0x9a6a3a, light: 0xc8945a, dark: 0x5e3e1e } as const;
export const BRICK = { main: 0xa8442a, light: 0xd0643e, dark: 0x6a2a1a } as const;
export const SMOKE = { light: 0xc9ced8, dark: 0x8a909e } as const;

/** Ghost tints and frames. */
export const UI = {
  ok: 0x3ad0ff,
  bad: 0xff4a3a,
  hover: 0xe2e8ef,
  select: 0xffd23f,
  remove: 0xff4a3a,
  radius: 0xffb347,
} as const;

export const rgbOf = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

/** Mix `a` toward `b` by `t` in 0..1. */
export function mix(a: number, b: number, t: number): number {
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
  return (r << 16) | (g << 8) | bl;
}
export const lighten = (c: number, t: number): number => mix(c, 0xffffff, t);
export const darken = (c: number, t: number): number => mix(c, 0x000000, t);

export const css = (c: number, a = 1): string => {
  const [r, g, b] = rgbOf(c);
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
};

/**
 * The six palette roles of an item icon, derived from its three colours. The item shader in
 * `shaders.ts` does the same arithmetic; keep them together.
 */
export function itemRoles(c0: number, c1: number, c2: number): Record<string, number> {
  return { a: c0, b: c1, c: c2, h: lighten(c1, 0.45), d: darken(c2, 0.35), o: OUTLINE };
}
