import type { FactorySort, ItemMeta, LotKind, NewListing, NewLot, RecipeStep } from '../../web/src/online/types';
import { LIMITS } from '../../web/src/online/types';
import { HttpError } from './http';

type Obj = Record<string, unknown>;

function bad(message: string): never {
  throw new HttpError(400, message);
}

export function object(v: unknown, what: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(`${what} must be an object`);
  return v as Obj;
}

export function int(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) {
    bad(`${what} must be a whole number from ${min} to ${max}`);
  }
  return v;
}

function finite(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) bad(`${what} must be a number from ${min} to ${max}`);
  return v;
}

const KEY = /^[0-9a-fA-F]{16}$/;

export function key(v: unknown, what = 'key'): string {
  if (typeof v !== 'string' || !KEY.test(v)) bad(`${what} must be 16 hex digits`);
  return v.toLowerCase();
}

/** Visible text without control or format characters. */
function text(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string') bad(`${what} must be text`);
  const s = v.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (s.length === 0 || s.length > max) bad(`${what} must be 1 to ${max} characters`);
  if (/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(s)) bad(`${what} contains characters that cannot be shown`);
  return s;
}

const NAME = /^[\p{L}\p{N}](?:[\p{L}\p{N} '&.-]*[\p{L}\p{N}.])?$/u;

/** Returns the display name and the key that makes names unique regardless of case and width. */
export function factoryName(v: unknown): { name: string; nameKey: string } {
  if (typeof v !== 'string') bad('Factory name must be text');
  const name = v.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) {
    bad(`Factory name must be ${LIMITS.nameMin} to ${LIMITS.nameMax} characters`);
  }
  if (!NAME.test(name)) bad("Factory name may use letters, digits, spaces and ' & . -");
  return { name, nameKey: name.toLocaleLowerCase('en-US') };
}

export const SHAPES = 32;
export const MACHINE_KINDS = 16;

export function itemMeta(v: unknown): ItemMeta {
  const o = object(v, 'item');
  const colors = o.colors;
  if (!Array.isArray(colors) || colors.length !== 3) bad('item.colors must hold three colours');
  return {
    key: key(o.key, 'item.key'),
    name: text(o.name, 'item.name', 48),
    shape: int(o.shape, 'item.shape', 0, SHAPES - 1),
    colors: [
      int(colors[0], 'item.colors', 0, 0xffffff),
      int(colors[1], 'item.colors', 0, 0xffffff),
      int(colors[2], 'item.colors', 0, 0xffffff),
    ],
    tier: int(o.tier, 'item.tier', 0, 255),
    value: finite(o.value, 'item.value', 0, LIMITS.maxPrice),
  };
}

/**
 * A recipe is bottom-up and closed: every input is made by an earlier step or is a raw resource, and the
 * last step makes `target`. Raw items have an empty recipe.
 */
export function recipe(v: unknown, target: string, required: boolean): RecipeStep[] {
  if (!Array.isArray(v)) bad('recipe must be a list');
  if (v.length > LIMITS.maxRecipeSteps) bad(`recipe has more than ${LIMITS.maxRecipeSteps} steps`);
  if (required && v.length === 0) bad('recipe must not be empty');
  const made = new Set<string>();
  const raw = new Set<string>();
  const steps = v.map((s: unknown, i): RecipeStep => {
    const o = object(s, `recipe[${i}]`);
    const step: RecipeStep = {
      key: key(o.key, `recipe[${i}].key`),
      machine: int(o.machine, `recipe[${i}].machine`, 1, MACHINE_KINDS),
      a: key(o.a, `recipe[${i}].a`),
      b: o.b === null || o.b === undefined ? null : key(o.b, `recipe[${i}].b`),
    };
    if (made.has(step.key)) bad(`recipe makes ${step.key} twice`);
    for (const input of step.b === null ? [step.a] : [step.a, step.b]) {
      if (input === step.key) bad('recipe step uses its own output');
      if (!made.has(input)) raw.add(input);
    }
    if (raw.has(step.key)) bad('recipe uses an item before making it');
    made.add(step.key);
    return step;
  });
  if (raw.size > LIMITS.rawResources) bad('recipe needs more raw resources than exist');
  if (steps.length > 0 && steps[steps.length - 1]!.key !== target) bad('recipe does not end with the item');
  return steps;
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

function lot(v: unknown): NewLot {
  const o = object(v, 'lot');
  const kind = o.kind as LotKind;
  switch (kind) {
    case 'license': {
      const k = key(o.key, 'lot.key');
      return { kind, key: k, recipe: recipe(o.recipe, k, true) };
    }
    case 'goods': {
      const item = itemMeta(o.item);
      return {
        kind,
        item,
        recipe: recipe(o.recipe, item.key, false),
        amount: int(o.amount, 'lot.amount', 1, LIMITS.maxGoods),
      };
    }
    case 'machine':
      return {
        kind,
        machine: int(o.machine, 'lot.machine', 1, MACHINE_KINDS),
        amount: int(o.amount, 'lot.amount', 1, LIMITS.maxMachines),
      };
    default:
      return bad('lot.kind must be license, goods or machine');
  }
}

export function newListing(v: unknown): NewListing {
  const o = object(v, 'listing');
  if (typeof o.requestId !== 'string' || !REQUEST_ID.test(o.requestId)) {
    bad('requestId must be 8 to 64 letters, digits, - or _');
  }
  return { requestId: o.requestId, price: int(o.price, 'price', 1, LIMITS.maxPrice), lot: lot(o.lot) };
}

export function id(v: string | undefined, what: string): number {
  if (v === undefined || !/^[1-9][0-9]{0,15}$/.test(v)) bad(`${what} must be a positive id`);
  const n = Number(v);
  if (!Number.isSafeInteger(n)) bad(`${what} must be a positive id`);
  return n;
}

export function search(v: string | null): string | null {
  if (v === null || v.trim() === '') return null;
  return text(v, 'search', 48).toLocaleLowerCase('en-US');
}

export function paging(params: URLSearchParams): { limit: number; offset: number } {
  const limit = params.get('limit');
  const offset = params.get('offset');
  return {
    limit: limit === null ? 30 : int(Number(limit), 'limit', 1, 50),
    offset: offset === null ? 0 : int(Number(offset), 'offset', 0, 10_000),
  };
}

export function factorySort(v: string | null): FactorySort {
  if (v === null || v === 'newest') return 'newest';
  if (v === 'patents') return 'patents';
  return bad('sort must be newest or patents');
}

export function lotKind(v: string | null): LotKind | null {
  if (v === null || v === '' || v === 'all') return null;
  if (v === 'license' || v === 'goods' || v === 'machine') return v;
  return bad('kind must be license, goods or machine');
}
