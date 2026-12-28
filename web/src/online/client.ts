import type {
  AckReply,
  BuyReply,
  Factory,
  FactorySort,
  Health,
  ItemMeta,
  JoinReply,
  LikeReply,
  Listing,
  ListingReply,
  LotKind,
  Mailbox,
  Me,
  NewListing,
  RegisterReply,
  SnapshotReply,
  WorldPatent,
} from './types';

/** Offline is a normal state, so it is a result, not an exception. */
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; offline: true; message: string }
  | { ok: false; offline: false; status: number; message: string; retryAfter: number | null };

const fromBuild: unknown = import.meta.env.VITE_PIXEMBLY_SERVER;
/** Empty in a release built without a registry: a public page must not call the visitor's own machine. */
export const DEFAULT_SERVER =
  typeof fromBuild === 'string' && fromBuild !== '' ? fromBuild.replace(/\/+$/, '') : import.meta.env.DEV ? 'http://127.0.0.1:5190' : '';
const SERVER_KEY = 'pixembly.server';
const TOKEN_KEY = 'pixembly.online.token';
const FACTORY_KEY = 'pixembly.online.factory';
const TIMEOUT_MS = 8_000;
const SNAPSHOT_TIMEOUT_MS = 30_000;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Read on every request, so a change in Settings applies at once. Empty when there is no registry. */
export function serverUrl(): string {
  return storage()?.getItem(SERVER_KEY)?.trim().replace(/\/+$/, '') || DEFAULT_SERVER;
}

export interface Identity {
  token: string;
  id: number;
  name: string;
}

export function identity(): Identity | null {
  const s = storage();
  const token = s?.getItem(TOKEN_KEY);
  const factory = s?.getItem(FACTORY_KEY);
  if (!token || !factory) return null;
  try {
    const parsed: unknown = JSON.parse(factory);
    if (typeof parsed !== 'object' || parsed === null || !('id' in parsed) || !('name' in parsed)) return null;
    const { id, name } = parsed;
    return typeof id === 'number' && typeof name === 'string' ? { token, id, name } : null;
  } catch {
    return null;
  }
}

export function remember(reply: JoinReply): Identity {
  storage()?.setItem(TOKEN_KEY, reply.token);
  storage()?.setItem(FACTORY_KEY, JSON.stringify({ id: reply.factory.id, name: reply.factory.name }));
  return { token: reply.token, id: reply.factory.id, name: reply.factory.name };
}

export function forget(): void {
  storage()?.removeItem(TOKEN_KEY);
  storage()?.removeItem(FACTORY_KEY);
}

/** A per-server, per-factory localStorage key, so two registries or two passes never share ledgers. */
export function scopedKey(name: string, who: Identity): string {
  return `pixembly.online.${name}:${serverUrl()}:${who.id}`;
}

const STATUS_TEXT: Record<number, string> = {
  400: 'The registry refused that request',
  401: 'Your registry pass is not valid any more; join again',
  403: 'That is not allowed',
  404: 'Not found on the registry',
  409: 'Someone got there first',
  413: 'That is too large for the registry',
  415: 'The registry refused that format',
  429: 'Too many requests; wait a moment',
};

interface Send {
  method?: 'GET' | 'POST' | 'PUT';
  json?: unknown;
  bytes?: Uint8Array;
  auth?: boolean;
  timeoutMs?: number;
}

async function send(path: string, opts: Send): Promise<Result<Response>> {
  const server = serverUrl();
  if (server === '') return { ok: false, offline: true, message: 'No registry is set up' };
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.bytes !== undefined) {
    headers['content-type'] = 'application/octet-stream';
    // Core.save() copies out of Wasm memory, so the bytes always sit in a plain ArrayBuffer.
    body = new Blob([opts.bytes as Uint8Array<ArrayBuffer>]);
  }
  if (opts.auth) {
    const who = identity();
    if (!who) return { ok: false, offline: false, status: 401, message: 'Join the registry first', retryAfter: null };
    headers.authorization = `Bearer ${who.token}`;
  }
  let res: Response;
  try {
    res = await fetch(server + path, {
      method: opts.method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body,
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
      credentials: 'omit',
    });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
    return {
      ok: false,
      offline: true,
      message: timedOut ? 'The registry did not answer in time' : 'The registry is not reachable',
    };
  }
  if (res.ok) return { ok: true, data: res };
  let message = STATUS_TEXT[res.status] ?? `The registry had a problem (${res.status})`;
  try {
    const parsed: unknown = await res.json();
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') {
      message = parsed.error;
    }
  } catch {
    // Keep the status text when the body is not the registry's JSON.
  }
  const retry = Number(res.headers.get('retry-after'));
  return { ok: false, offline: false, status: res.status, message, retryAfter: Number.isFinite(retry) && retry > 0 ? retry : null };
}

async function call<T>(path: string, opts: Send = {}): Promise<Result<T>> {
  const r = await send(path, opts);
  if (!r.ok) return r;
  try {
    return { ok: true, data: (await r.data.json()) as T };
  } catch {
    return { ok: false, offline: false, status: r.data.status, message: 'The registry sent an unreadable answer', retryAfter: null };
  }
}

function query(params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s === '' ? '' : `?${s}`;
}

export const api = {
  health: () => call<Health>('/health', { timeoutMs: 3_000 }),
  join: (name: string) => call<JoinReply>('/join', { json: { name } }),
  me: () => call<Me>('/me', { auth: true }),

  factories: (sort: FactorySort, q: string) =>
    call<Factory[]>(`/factories${query({ sort, q })}`, { auth: identity() !== null }),
  upload: (save: Uint8Array) =>
    call<SnapshotReply>('/factories/me/snapshot', { method: 'PUT', bytes: save, auth: true, timeoutMs: SNAPSHOT_TIMEOUT_MS }),
  async download(id: number): Promise<Result<Uint8Array>> {
    const r = await send(`/factories/${id}/snapshot`, { timeoutMs: SNAPSHOT_TIMEOUT_MS });
    if (!r.ok) return r;
    return { ok: true, data: new Uint8Array(await r.data.arrayBuffer()) };
  },
  like: (id: number) => call<LikeReply>(`/factories/${id}/like`, { method: 'POST', auth: true }),

  register: (item: ItemMeta) => call<RegisterReply>('/patents', { json: item, auth: true }),
  recentPatents: () => call<WorldPatent[]>('/patents/recent'),
  myPatents: () => call<WorldPatent[]>('/patents/mine', { auth: true }),

  listings: (kind: LotKind | null, q: string) =>
    call<Listing[]>(`/listings${query({ kind, q })}`, { auth: identity() !== null }),
  listing: (id: number) => call<Listing>(`/listings/${id}`),
  myListings: () => call<Listing[]>('/listings/mine', { auth: true }),
  createListing: (listing: NewListing) => call<ListingReply>('/listings', { json: listing, auth: true }),
  buy: (id: number) => call<BuyReply>(`/listings/${id}/buy`, { method: 'POST', auth: true }),
  cancel: (id: number) => call<ListingReply>(`/listings/${id}/cancel`, { method: 'POST', auth: true }),

  mailbox: () => call<Mailbox>('/mail', { auth: true }),
  ack: (id: number) => call<AckReply>(`/mail/${id}/ack`, { method: 'POST', auth: true }),
};
