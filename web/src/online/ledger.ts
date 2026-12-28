import type { Core, ItemInfo } from '../core/core';
import { Kind, NONE, Op, Query } from '../core/ids';
import { api, identity, scopedKey, type Identity } from './client';
import type { ItemMeta, Lot, Mail, NewListing, NewLot, OnlineHost, RecipeStep } from './types';
import { LIMITS } from './types';

/** Everything that moves goods, crates and money between the factory and the registry. */

/** Charter that unlocks each kind (docs/OYUN.md); kinds absent here are open from the start. */
export const UNLOCKED_BY: Partial<Record<Kind, number>> = {
  [Kind.press]: 1,
  [Kind.lathe]: 1,
  [Kind.splitter]: 2,
  [Kind.loom]: 2,
  [Kind.assembler]: 3,
  [Kind.tunnel]: 3,
  [Kind.sorter]: 4,
  [Kind.vat]: 4,
  [Kind.express]: 4,
  [Kind.drive]: 5,
  [Kind.rail]: 6,
  [Kind.hall]: 7,
};

export function itemMeta(info: ItemInfo): ItemMeta {
  return {
    key: info.key.toLowerCase(),
    name: info.name,
    shape: info.shape,
    colors: info.colors,
    tier: info.tier,
    value: info.value,
  };
}

function hasInput(i: number): boolean {
  return i >= 0 && i !== NONE;
}

/** The steps that make item `i` from raw resources, bottom-up; null when part of it has no recipe. */
export function recipeOf(core: Core, i: number): RecipeStep[] | null {
  const steps: RecipeStep[] = [];
  const keys = new Map<number, string>();
  const visit = (at: number, depth: number): string | null => {
    const known = keys.get(at);
    if (known !== undefined) return known;
    const info = core.query(Query.item, at);
    const key = info.key.toLowerCase();
    if (info.raw) {
      keys.set(at, key);
      return key;
    }
    if (depth > 64 || !hasInput(info.a)) return null;
    const a = visit(info.a, depth + 1);
    const b = hasInput(info.b) ? visit(info.b, depth + 1) : null;
    if (a === null || (hasInput(info.b) && b === null)) return null;
    steps.push({ key, machine: info.machine, a, b });
    keys.set(at, key);
    return key;
  };
  if (visit(i, 0) === null || steps.length > LIMITS.maxRecipeSteps) return null;
  return steps;
}

/**
 * Replays a recipe with `learn` and returns the item's index in this save, or an error message.
 * Keys are deterministic, so a different key means the listing describes an item that cannot exist.
 */
export function learnItem(core: Core, item: ItemMeta, recipe: readonly RecipeStep[]): number | string {
  const index = new Map<string, number>();
  for (let i = 0; i < LIMITS.rawResources; i++) index.set(core.query(Query.item, i).key.toLowerCase(), i);
  for (const step of recipe) {
    const a = index.get(step.a);
    const b = step.b === null ? -1 : index.get(step.b);
    if (a === undefined || b === undefined) return `${item.name} needs an ingredient this factory cannot make`;
    const made = core.command(Op.learn, step.machine, a, b);
    if (made < 0) return `${item.name} cannot be made here`;
    if (core.query(Query.item, made).key.toLowerCase() !== step.key) {
      return `${item.name} does not match its recipe; the trade is refused`;
    }
    index.set(step.key, made);
  }
  return index.get(item.key) ?? `${item.name} does not match its recipe; the trade is refused`;
}

/** A listing's goods or license must be makeable here before any money moves. */
export function checkLot(core: Core, lot: Lot): string | null {
  if (lot.kind === 'machine') return null;
  const r = learnItem(core, lot.item, lot.recipe);
  return typeof r === 'string' ? r : null;
}

function readSet(key: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeSet(key: string, set: Set<string>, keep: number): void {
  localStorage.setItem(key, JSON.stringify([...set].slice(-keep)));
}

/** Puts what a mail carries into the factory. Nothing changes when it returns an error. */
function deliver(host: OnlineHost, mail: Mail): string | null {
  const core = host.core();
  const lot = mail.deliver;
  if (lot !== null) {
    if (lot.kind === 'machine') {
      if (core.command(Op.crateAdd, lot.machine, lot.amount) < 0) return 'The crates could not be unloaded';
    } else {
      const item = learnItem(core, lot.item, lot.recipe);
      if (typeof item === 'string') return item;
      const r = lot.kind === 'goods' ? core.command(Op.deposit, item, lot.amount) : core.command(Op.world, item, 2);
      // -8: this factory already holds the patent or a license, which is at least what was bought.
      if (r < 0 && !(lot.kind === 'license' && r === -8)) return `${lot.item.name} could not be stored`;
    }
  }
  if (mail.money !== 0) host.grant(mail.money);
  return null;
}

/**
 * Applies a mail once, then acknowledges it. The applied set in localStorage guards against a second
 * application when the acknowledge is lost and the mail comes back.
 */
export async function collect(host: OnlineHost, mail: Mail): Promise<{ ok: true } | { ok: false; message: string }> {
  const who = identity();
  if (!who) return { ok: false, message: 'Join the registry first' };
  const key = scopedKey('applied', who);
  const applied = readSet(key);
  const id = String(mail.id);
  if (!applied.has(id)) {
    const error = deliver(host, mail);
    if (error !== null) return { ok: false, message: error };
    applied.add(id);
    writeSet(key, applied, 2_000);
  }
  const ack = await api.ack(mail.id);
  return ack.ok ? { ok: true } : { ok: false, message: ack.message };
}

interface Pending {
  listing: NewListing;
  /** Item index in this save for goods, so a refused listing can put them back. */
  item: number | null;
}

function isPending(x: unknown): x is Pending {
  if (typeof x !== 'object' || x === null || !('listing' in x) || !('item' in x)) return false;
  const { listing, item } = x;
  return (
    (item === null || typeof item === 'number') &&
    typeof listing === 'object' &&
    listing !== null &&
    'requestId' in listing &&
    typeof listing.requestId === 'string' &&
    'lot' in listing
  );
}

function readPending(who: Identity): Pending[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(scopedKey('pending', who)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isPending) : [];
  } catch {
    return [];
  }
}

function writePending(who: Identity, list: Pending[]): void {
  localStorage.setItem(scopedKey('pending', who), JSON.stringify(list));
}

function giveBack(core: Core, p: Pending): void {
  const lot = p.listing.lot;
  if (lot.kind === 'goods' && p.item !== null) core.command(Op.deposit, p.item, lot.amount);
  else if (lot.kind === 'machine') core.command(Op.crateAdd, lot.machine, lot.amount);
}

type SellResult = { ok: true } | { ok: false; message: string; waiting: boolean };

async function publish(host: OnlineHost, who: Identity, p: Pending): Promise<SellResult> {
  const r = await api.createListing(p.listing);
  // Re-read after the await: another publish of the same request may have settled it meanwhile.
  const all = readPending(who);
  const rest = all.filter((x) => x.listing.requestId !== p.listing.requestId);
  const mine = rest.length !== all.length;
  if (r.ok) {
    writePending(who, rest);
    return { ok: true };
  }
  // A refusal is final; an outage or a busy registry is retried later with the same request id.
  if (!r.offline && r.status !== 429 && r.status < 500) {
    writePending(who, rest);
    if (mine) giveBack(host.core(), p);
    return { ok: false, message: r.message, waiting: false };
  }
  return { ok: false, message: r.message, waiting: true };
}

/** Moves the goods or crates into escrow first, so they cannot be sold twice, then lists them. */
export async function sell(host: OnlineHost, price: number, lot: NewLot, item: number | null): Promise<SellResult> {
  const who = identity();
  if (!who) return { ok: false, message: 'Join the registry first', waiting: false };
  const core = host.core();
  if (lot.kind === 'goods') {
    if (item === null || core.command(Op.withdraw, item, lot.amount) < 0) {
      return { ok: false, message: 'Not enough of that in the warehouse', waiting: false };
    }
  } else if (lot.kind === 'machine') {
    if (core.command(Op.crateTake, lot.machine, lot.amount) < 0) {
      return { ok: false, message: 'Not enough crated machines; pack one in the factory first', waiting: false };
    }
  }
  const p: Pending = { listing: { requestId: crypto.randomUUID(), price, lot }, item };
  writePending(who, [...readPending(who), p]);
  return publish(host, who, p);
}

/** Retries listings whose answer was lost; returns how many still wait. */
export async function flushPending(host: OnlineHost): Promise<number> {
  const who = identity();
  if (!who) return 0;
  let waiting = 0;
  for (const p of readPending(who)) {
    const r = await publish(host, who, p);
    if (!r.ok && r.waiting) waiting++;
  }
  return waiting;
}

export function pendingCount(): number {
  const who = identity();
  return who ? readPending(who).length : 0;
}

/**
 * Registers a patented item as a world first and marks it in the save. Fire-and-forget: never throws,
 * does nothing offline or without a pass, and remembers keys it has already settled.
 */
export async function claimWorldFirst(host: OnlineHost, item: number): Promise<void> {
  const who = identity();
  if (!who) return;
  try {
    const core = host.core();
    const info = core.query(Query.item, item);
    if (info.owner !== 1 || info.raw || info.scrap) return;
    const key = scopedKey('claimed', who);
    const claimed = readSet(key);
    const meta = itemMeta(info);
    if (claimed.has(meta.key)) return;
    const r = await api.register(meta);
    if (!r.ok) return;
    core.command(Op.world, item, r.data.patent.inventor.id === who.id ? 1 : 0);
    claimed.add(meta.key);
    writeSet(key, claimed, 5_000);
  } catch {
    // The registry is optional; a failure here must never reach the game loop.
  }
}

/** Claims every patent this factory holds that the registry has not seen yet. */
export async function claimAll(host: OnlineHost): Promise<void> {
  const core = host.core();
  for (const i of core.query(Query.inventions)) await claimWorldFirst(host, i);
}
