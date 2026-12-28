import type { Core } from '../core/core';

/** What the game session gives the online panel (docs/WEB.md). */
export interface OnlineHost {
  core(): Core;
  /** Money from a settled trade, may be negative. */
  grant(amount: number): void;
  /** Opens a read-only running factory. */
  visit(save: Uint8Array, owner: string): void;
  leaveVisit(): void;
}

/** Wire shapes shared by `server/` and the client. Keys are 16 lowercase hex digits. */

export interface ItemMeta {
  key: string;
  name: string;
  shape: number;
  colors: [number, number, number];
  tier: number;
  value: number;
}

/**
 * One crafting step: `machine` turns input keys `a` (and `b`) into `key`. A recipe lists steps bottom-up;
 * an input that no earlier step makes is a raw resource.
 */
export interface RecipeStep {
  key: string;
  machine: number;
  a: string;
  b: string | null;
}

export interface Factory {
  id: number;
  name: string;
  patents: number;
  likes: number;
  /** Milliseconds since the epoch of the last upload, null before the first. */
  snapshotAt: number | null;
  snapshotBytes: number;
  liked: boolean;
  mine: boolean;
}

export interface Me {
  id: number;
  name: string;
  patents: number;
  likes: number;
  snapshotAt: number | null;
}

export interface JoinReply {
  token: string;
  factory: Me;
}

export interface WorldPatent {
  item: ItemMeta;
  inventor: { id: number; name: string };
  registeredAt: number;
}

export interface RegisterReply {
  patent: WorldPatent;
  /** True when this request made the caller the world inventor. */
  first: boolean;
}

export type LotKind = 'license' | 'goods' | 'machine';

export type Lot =
  | { kind: 'license'; item: ItemMeta; recipe: RecipeStep[] }
  | { kind: 'goods'; item: ItemMeta; recipe: RecipeStep[]; amount: number }
  | { kind: 'machine'; machine: number; amount: number };

export type ListingStatus = 'open' | 'sold' | 'cancelled';

export interface Listing {
  id: number;
  status: ListingStatus;
  price: number;
  seller: { id: number; name: string };
  /** Browse results leave `recipe` empty; mail carries the full tree. */
  lot: Lot;
  /** Licenses sell many times; goods and machines once. */
  sales: number;
  createdAt: number;
  mine: boolean;
}

export type NewLot =
  | { kind: 'license'; key: string; recipe: RecipeStep[] }
  | { kind: 'goods'; item: ItemMeta; recipe: RecipeStep[]; amount: number }
  | { kind: 'machine'; machine: number; amount: number };

export interface NewListing {
  /** Client-chosen id: repeating a create with the same id returns the first listing. */
  requestId: string;
  price: number;
  lot: NewLot;
}

export interface ListingReply {
  listing: Listing;
  repeat: boolean;
}

export type MailKind = 'receipt' | 'payment' | 'return';

export interface Mail {
  id: number;
  kind: MailKind;
  listingId: number;
  /** Signed money to grant on collection. */
  money: number;
  /** What enters the factory on collection, if anything. */
  deliver: Lot | null;
  /** What the trade was about, for display. */
  about: Lot;
  counterparty: string | null;
  createdAt: number;
  ackedAt: number | null;
}

export interface Mailbox {
  pending: Mail[];
  recent: Mail[];
}

export interface BuyReply {
  receipt: Mail;
  repeat: boolean;
}

export interface AckReply {
  mail: Mail;
  /** False when an earlier acknowledge already collected it. */
  first: boolean;
}

export interface LikeReply {
  likes: number;
  liked: boolean;
}

export interface SnapshotReply {
  snapshotAt: number;
  bytes: number;
}

export interface Health {
  ok: true;
  name: string;
  version: number;
}

export type FactorySort = 'newest' | 'patents';

export const LIMITS = {
  snapshotBytes: 2 * 1024 * 1024,
  /** Prices and amounts stay inside the i32 arguments of `px_command`. */
  maxPrice: 1_000_000_000,
  maxGoods: 100_000,
  maxMachines: 1_000,
  maxRecipeSteps: 256,
  rawResources: 8,
  nameMin: 3,
  nameMax: 24,
} as const;
