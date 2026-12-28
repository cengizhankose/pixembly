/** Mirror of `core/types.blood` and the tables in `docs/CONTRACT.md`. Change all three together. */

export const NONE = 0xffffffff;
export const MAP_W = 256;
export const MAP_H = 256;
export const TICKS_PER_SECOND = 20;

export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export const Kind = {
  belt: 1,
  splitter: 2,
  tunnel: 3,
  sorter: 4,
  express: 5,
  extractor: 6,
  furnace: 7,
  press: 8,
  lathe: 9,
  loom: 10,
  assembler: 11,
  vat: 12,
  depot: 13,
  drive: 14,
  rail: 15,
  hall: 16,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export const Op = {
  place: 1,
  remove: 2,
  rotate: 3,
  configure: 4,
  patent: 20,
  license: 21,
  keep: 22,
  sell: 23,
  acceptContract: 24,
  declineContract: 25,
  judge: 26,
  withdrawExhibit: 27,
  grant: 30,
  withdraw: 31,
  deposit: 32,
  learn: 33,
  crateAdd: 34,
  crateTake: 35,
  pack: 36,
  world: 37,
} as const;
export type Op = (typeof Op)[keyof typeof Op];

export const Query = {
  building: 1,
  kinds: 2,
  item: 20,
  warehouse: 21,
  inventions: 22,
  charter: 23,
  contracts: 24,
  rivals: 25,
  exhibition: 26,
  stats: 27,
} as const;
export type Query = (typeof Query)[keyof typeof Query];

export const Ev = {
  built: 1,
  removed: 2,
  produced: 3,
  invention: 4,
  patented: 5,
  rivalPatent: 6,
  charter: 7,
  contractNew: 8,
  contractDone: 9,
  contractLost: 10,
  sold: 11,
  won: 12,
  rivalProgress: 13,
  rotated: 14,
  juryLost: 15,
  investor: 16,
} as const;

/** Fallbacks; `Session` words most of them with the building, item and money involved. */
export const ERRORS: Record<number, string> = {
  [-1]: 'Outside the factory grounds: stay inside the fence',
  [-2]: 'Tile is occupied: remove what stands there first',
  [-3]: 'Extractors must stand on a resource deposit',
  [-4]: 'Not enough money. Removing a building refunds it in full',
  [-5]: 'Not unlocked yet: fulfil more charters',
  [-6]: 'Nothing there',
  [-7]: 'That cannot be done here',
  [-8]: 'Already done',
  [-9]: 'Not in the warehouse: tick Keep on it in the Notebook',
  [-10]: 'That choice is not valid',
};
