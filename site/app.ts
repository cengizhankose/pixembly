import { cookie, Limiter, same, seal, unseal } from './auth';
import type { Kind, Store } from './store';

export interface Asset {
  body: Uint8Array<ArrayBuffer>;
  gzip: Uint8Array<ArrayBuffer> | null;
  type: string;
}
export interface Options {
  store: Store;
  /** Path -> file, e.g. `/index.html`. */
  assets: Map<string, Asset>;
  secret: string;
  inboxPassword: string;
  /** False only for plain http in tests and local runs. */
  secure: boolean;
  log?: (line: string) => void;
}

const PLAYER_DAYS = 400;
const INBOX_DAYS = 30;
const DAY = 86_400_000;
const MAX_BODY = 32 * 1024;
const MAX_TEXT = 4000;
const EMAIL = /^[^\s@"(),:;<>[\\\]]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/;
const KINDS: readonly string[] = ['bug', 'idea', 'hello'];

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function normalEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && !email.includes('..') && EMAIL.test(email) ? email : null;
}

/** Keeps the known fields only, so nobody can fill the inbox with odd data. */
export function cleanContext(value: unknown, agent: string): Record<string, unknown> {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : null);
  return {
    screen: v.screen === 'game' ? 'game' : 'title',
    charter: number(v.charter),
    minutes: number(v.minutes),
    inventions: number(v.inventions),
    buildings: number(v.buildings),
    viewport: typeof v.viewport === 'string' ? v.viewport.slice(0, 20) : null,
    touch: v.touch === true,
    build: typeof v.build === 'string' ? v.build.slice(0, 40) : null,
    agent: agent.slice(0, 300),
  };
}

export function createApp(o: Options): (req: Request, address: string) => Promise<Response> {
  const joins = new Limiter(60, 3_600_000);
  const notes = new Limiter(10, 3_600_000);
  // The address can be faked by going around Cloudflare, so these two count everybody together.
  const allJoins = new Limiter(2000, 3_600_000);
  const logins = new Limiter(100, 900_000);

  const json = (status: number, value: unknown, headers: Record<string, string> = {}) =>
    Response.json(value, { status, headers: { 'cache-control': 'no-store', ...headers } });
  const setCookie = (name: string, value: string, path: string, days: number, site: 'Lax' | 'Strict') =>
    `${name}=${value}; Path=${path}; Max-Age=${days * 86_400}; HttpOnly; SameSite=${site}${o.secure ? '; Secure' : ''}`;

  // The cookie carries the address too, so a known player gets in while storage is down.
  const playerOf = (req: Request): { id: number; email: string } | null => {
    const [id, email] = (unseal(o.secret, 'player', cookie(req, 'pixembly'), Date.now()) ?? '').split('~');
    return id && email ? { id: Number(id), email: Buffer.from(email, 'base64url').toString() } : null;
  };
  const playerCookie = (id: number, email: string) => {
    const value = `${id}~${Buffer.from(email).toString('base64url')}`;
    return setCookie('pixembly', seal(o.secret, 'player', value, Date.now() + PLAYER_DAYS * DAY), '/', PLAYER_DAYS, 'Lax');
  };
  const isOwner = (req: Request) => unseal(o.secret, 'inbox', cookie(req, 'pixembly_inbox'), Date.now()) === 'owner';

  async function body(req: Request): Promise<Record<string, unknown>> {
    const origin = req.headers.get('origin');
    if (origin !== null && URL.parse(origin)?.host !== req.headers.get('host')) throw new Refusal(403, 'Wrong origin');
    if (!req.headers.get('content-type')?.startsWith('application/json')) throw new Refusal(415, 'Send JSON');
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new Refusal(413, 'Too long');
    const text = await req.text();
    if (text.length > MAX_BODY) throw new Refusal(413, 'Too long');
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // Falls through to the refusal.
    }
    throw new Refusal(400, 'That did not arrive in one piece. Try again.');
  }

  function asset(req: Request, path: string, cache: string, status = 200): Response {
    const file = o.assets.get(path);
    if (!file) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
    const packed = file.gzip !== null && /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '');
    const headers: Record<string, string> = { 'content-type': file.type, 'cache-control': cache };
    if (file.gzip) headers.vary = 'accept-encoding';
    if (packed) headers['content-encoding'] = 'gzip';
    return new Response(packed ? file.gzip : file.body, { status, headers });
  }

  async function route(req: Request, address: string): Promise<Response> {
    const path = new URL(req.url).pathname;
    const get = req.method === 'GET' || req.method === 'HEAD';
    const now = Date.now();

    if (req.method === 'POST') {
      switch (path) {
        case '/api/join': {
          const b = await body(req);
          const email = normalEmail(b.email);
          if (!email) throw new Refusal(400, 'That does not look like an email address. Check it once more.');
          if (!joins.allow(address, now) || !allJoins.allow('all', now)) throw new Refusal(429, 'Too many tries from here. Wait an hour and try again.');
          const id = await o.store.join(email, b.news === true);
          return json(200, { email }, { 'set-cookie': playerCookie(id, email) });
        }
        case '/api/leave':
          await body(req);
          return new Response(null, { status: 204, headers: { 'set-cookie': setCookie('pixembly', '', '/', 0, 'Lax') } });
        case '/api/feedback': {
          const player = playerOf(req);
          if (player === null) throw new Refusal(401, 'Enter your email first.');
          const b = await body(req);
          const text = typeof b.text === 'string' ? b.text.trim() : '';
          if (typeof b.kind !== 'string' || !KINDS.includes(b.kind)) throw new Refusal(400, 'Choose what it is about.');
          if (text === '') throw new Refusal(400, 'Write a few words first.');
          if (text.length > MAX_TEXT) throw new Refusal(400, `Keep it under ${MAX_TEXT} characters.`);
          if (!notes.allow(String(player.id), now)) throw new Refusal(429, 'That is a lot of letters for one hour. Try again later.');
          const kept = await o.store.feedback(player.id, b.kind as Kind, text, cleanContext(b.context, req.headers.get('user-agent') ?? ''));
          if (!kept) throw new Refusal(401, 'Enter your email first.');
          return new Response(null, { status: 204 });
        }
        case '/inbox/login': {
          const b = await body(req);
          if (!logins.allow('owner', now)) throw new Refusal(429, 'Too many tries. Wait 15 minutes.');
          if (typeof b.password !== 'string' || !same(b.password, o.inboxPassword)) throw new Refusal(401, 'Wrong password');
          const sealed = seal(o.secret, 'inbox', 'owner', now + INBOX_DAYS * DAY);
          return new Response(null, {
            status: 204,
            headers: { 'set-cookie': setCookie('pixembly_inbox', sealed, '/inbox', INBOX_DAYS, 'Strict') },
          });
        }
        case '/inbox/done':
        case '/inbox/forget': {
          if (!isOwner(req)) throw new Refusal(401, 'Sign in');
          const b = await body(req);
          if (typeof b.id !== 'number' || !Number.isInteger(b.id)) throw new Refusal(400, 'Which one?');
          if (path === '/inbox/done') await o.store.done(b.id, b.done === true);
          else await o.store.forget(b.id);
          return new Response(null, { status: 204 });
        }
      }
    }
    if (!get) throw new Refusal(405, 'Not that way');

    switch (path) {
      case '/api/session': {
        const player = playerOf(req);
        if (player === null) return json(200, { email: null });
        let email: string | null;
        try {
          email = await o.store.seen(player.id);
        } catch {
          o.log?.('GET /api/session: storage down, trusting the cookie');
          return json(200, { email: player.email });
        }
        return email === null
          ? json(200, { email: null }, { 'set-cookie': setCookie('pixembly', '', '/', 0, 'Lax') })
          : json(200, { email }, { 'set-cookie': playerCookie(player.id, email) });
      }
      case '/pixembly.wasm':
        if (playerOf(req) === null) throw new Refusal(401, 'Enter your email to play.');
        // Private: a shared cache must not hand it to people without the cookie.
        return asset(req, path, 'private, no-cache');
      case '/inbox/data':
        if (!isOwner(req)) throw new Refusal(401, 'Sign in');
        return json(200, await o.store.inbox());
      case '/inbox':
      case '/inbox/':
        return asset(req, '/inbox.html', 'no-store');
      case '/inbox/inbox.js':
        return asset(req, '/inbox.js', 'no-cache');
      case '/privacy':
        return asset(req, '/privacy.html', 'no-cache');
      case '/health':
        return json(200, { ok: true });
      case '/':
        return asset(req, '/index.html', 'no-cache');
      default:
        return asset(req, path.startsWith('/assets/') ? path : '', 'public, max-age=31536000, immutable');
    }
  }

  return async (req, address) => {
    let res: Response;
    try {
      res = await route(req, address);
    } catch (e) {
      if (e instanceof Refusal) res = json(e.status, { error: e.message });
      else {
        // Never the message: a database error can quote the row, and rows hold addresses.
        o.log?.(`${req.method} ${new URL(req.url).pathname} failed: ${e instanceof Error ? ((e as { code?: string }).code ?? e.name) : 'unknown'}`);
        res = json(503, { error: 'The office is closed for a moment. Try again shortly.' });
      }
    }
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    if (new URL(req.url).pathname.startsWith('/inbox')) {
      res.headers.set('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
      res.headers.set('x-robots-tag', 'noindex');
    }
    return res;
  };
}
