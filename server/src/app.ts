import type { Database } from 'bun:sqlite';
import type { Health } from '../../web/src/online/types';
import { LIMITS } from '../../web/src/online/types';
import { HttpError, json, readBytes, readJson } from './http';
import { RateLimiter } from './ratelimit';
import { Store } from './store';
import * as v from './validate';

export interface Limits {
  /** Requests per minute from one address. */
  perAddress: number;
  /** Requests per minute with one token. */
  perToken: number;
  /** Factories created per hour from one address. */
  joinsPerAddress: number;
  snapshotEveryMs: number;
}

export const DEFAULT_LIMITS: Limits = {
  perAddress: 300,
  perToken: 120,
  joinsPerAddress: 5,
  snapshotEveryMs: 60_000,
};

export const DEFAULT_ORIGINS = [
  'http://127.0.0.1:5180',
  'http://localhost:5180',
  'http://127.0.0.1:5181',
  'http://localhost:5181',
];

export interface AppOptions {
  db: Database;
  origins?: readonly string[];
  limits?: Partial<Limits>;
  now?: () => number;
  /** Receives one line per request: method, path, status, duration. Never headers or bodies. */
  log?: (line: string) => void;
}

export interface App {
  handle(req: Request, address: string): Promise<Response>;
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token: string): string {
  return new Bun.CryptoHasher('sha256').update(token).digest('hex');
}

export function createApp(opts: AppOptions): App {
  const now = opts.now ?? Date.now;
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const origins = new Set(opts.origins ?? DEFAULT_ORIGINS);
  const store = new Store(opts.db, now);
  const limiter = new RateLimiter(now);
  const log = opts.log ?? (() => {});

  function limit(bucket: string, max: number, windowMs: number): void {
    const wait = limiter.hit(bucket, max, windowMs);
    if (wait > 0) throw new HttpError(429, `Too many requests, try again in ${wait} s`, { 'retry-after': String(wait) });
  }

  /** The caller's factory id, null without a token. A token that is present but unknown is refused. */
  function viewer(req: Request): number | null {
    const header = req.headers.get('authorization');
    if (header === null) return null;
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const id = TOKEN.test(token) ? store.factoryByTokenHash(hashToken(token)) : null;
    if (id === null) throw new HttpError(401, 'Unknown token; join again');
    limit(`token:${id}`, limits.perToken, 60_000);
    return id;
  }

  function auth(req: Request): number {
    const id = viewer(req);
    if (id === null) throw new HttpError(401, 'Join the registry first');
    return id;
  }

  async function route(req: Request, url: URL, address: string): Promise<Response> {
    const parts = url.pathname.split('/').filter((p) => p !== '');
    const [a, b, c] = parts;
    const method = req.method;
    const q = url.searchParams;
    if (parts.length > 3) throw new HttpError(404, 'Not found');

    if (method === 'GET' && a === 'health' && !b) {
      const body: Health = { ok: true, name: 'pixembly-registry', version: 1 };
      return json(200, body);
    }

    if (method === 'POST' && a === 'join' && !b) {
      const body = v.object(await readJson(req), 'body');
      const { name, nameKey } = v.factoryName(body.name);
      limit(`join:${address}`, limits.joinsPerAddress, 3_600_000);
      const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
      return json(201, store.join(name, nameKey, token, hashToken(token)));
    }

    if (method === 'GET' && a === 'me' && !b) return json(200, store.me(auth(req)));

    if (a === 'factories') {
      if (method === 'GET' && !b) {
        const { limit: n, offset } = v.paging(q);
        return json(200, store.factories(viewer(req), v.factorySort(q.get('sort')), v.search(q.get('q')), n, offset));
      }
      if (method === 'PUT' && b === 'me' && c === 'snapshot') {
        const id = auth(req);
        if (req.headers.get('content-type') !== 'application/octet-stream') {
          throw new HttpError(415, 'Send application/octet-stream');
        }
        const bytes = await readBytes(req, LIMITS.snapshotBytes);
        if (bytes.byteLength === 0) throw new HttpError(400, 'Empty save file');
        return json(200, store.putSnapshot(id, bytes, limits.snapshotEveryMs));
      }
      if (method === 'GET' && c === 'snapshot') {
        const bytes = store.snapshot(v.id(b, 'factory'));
        return new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } });
      }
      if (method === 'POST' && c === 'like') return json(200, store.like(auth(req), v.id(b, 'factory')));
    }

    if (a === 'patents') {
      if (method === 'POST' && !b) {
        const id = auth(req);
        const reply = store.register(id, v.itemMeta(await readJson(req)));
        return json(reply.first ? 201 : 200, reply);
      }
      if (method === 'GET' && b === 'recent' && !c) {
        const n = q.get('limit');
        return json(200, store.recentPatents(n === null ? 30 : v.int(Number(n), 'limit', 1, 100)));
      }
      if (method === 'GET' && b === 'mine' && !c) return json(200, store.patentsOf(auth(req)));
    }

    if (a === 'listings') {
      if (method === 'GET' && !b) {
        const { limit: n, offset } = v.paging(q);
        return json(200, store.listings(viewer(req), v.lotKind(q.get('kind')), v.search(q.get('q')), n, offset));
      }
      if (method === 'GET' && b === 'mine' && !c) return json(200, store.listingsOf(auth(req)));
      if (method === 'GET' && b && !c) return json(200, store.listing(viewer(req), v.id(b, 'listing')));
      if (method === 'POST' && !b) {
        const id = auth(req);
        const reply = store.createListing(id, v.newListing(await readJson(req)));
        return json(reply.repeat ? 200 : 201, reply);
      }
      if (method === 'POST' && c === 'buy') {
        const reply = store.buy(auth(req), v.id(b, 'listing'));
        return json(reply.repeat ? 200 : 201, reply);
      }
      if (method === 'POST' && c === 'cancel') return json(200, store.cancel(auth(req), v.id(b, 'listing')));
    }

    if (a === 'mail') {
      if (method === 'GET' && !b) return json(200, store.mailbox(auth(req)));
      if (method === 'POST' && c === 'ack') return json(200, store.ack(auth(req), v.id(b, 'mail')));
    }

    throw new HttpError(404, 'Not found');
  }

  function cors(origin: string | null): Record<string, string> {
    if (origin === null) return {};
    return {
      'access-control-allow-origin': origin,
      'access-control-expose-headers': 'retry-after',
      vary: 'Origin',
    };
  }

  return {
    async handle(req, address) {
      const started = performance.now();
      const url = new URL(req.url);
      const origin = req.headers.get('origin');
      let res: Response;
      if (origin !== null && !origins.has(origin)) {
        res = json(403, { error: 'Origin not allowed' });
      } else if (req.method === 'OPTIONS') {
        res = new Response(null, {
          status: 204,
          headers: {
            ...cors(origin),
            'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
            'access-control-allow-headers': 'authorization, content-type',
            'access-control-max-age': '600',
          },
        });
      } else {
        try {
          limit(`addr:${address}`, limits.perAddress, 60_000);
          res = await route(req, url, address);
        } catch (e) {
          if (e instanceof HttpError) {
            res = json(e.status, { error: e.message }, e.headers);
          } else {
            log(`error ${req.method} ${url.pathname}: ${e instanceof Error ? e.message : 'unknown'}`);
            res = json(500, { error: 'The registry hit an internal error' });
          }
        }
        for (const [k, val] of Object.entries(cors(origin))) res.headers.set(k, val);
      }
      res.headers.set('x-content-type-options', 'nosniff');
      res.headers.set('cache-control', 'no-store');
      log(`${req.method} ${url.pathname} ${res.status} ${(performance.now() - started).toFixed(1)}ms`);
      return res;
    },
  };
}
