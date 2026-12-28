import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import type {
  AckReply,
  BuyReply,
  Factory,
  ItemMeta,
  JoinReply,
  LikeReply,
  Listing,
  ListingReply,
  Mailbox,
  RecipeStep,
  RegisterReply,
} from '../../web/src/online/types';
import { createApp, type App, type Limits } from '../src/app';
import { openDatabase } from '../src/db';

const BASE = 'http://registry.test';
const ORIGIN = 'http://127.0.0.1:5180';
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function dbFile(): string {
  const dir = mkdtempSync(joinPath(tmpdir(), 'pixembly-'));
  dirs.push(dir);
  return joinPath(dir, 'registry.sqlite');
}

let clock = 1_000_000;
function makeApp(path = dbFile(), limits: Partial<Limits> = {}): App {
  return createApp({
    db: openDatabase(path),
    now: () => clock,
    limits: { perAddress: 10_000, perToken: 10_000, joinsPerAddress: 1_000, ...limits },
  });
}

interface Call {
  method?: string;
  token?: string;
  body?: unknown;
  raw?: BodyInit;
  headers?: Record<string, string>;
  address?: string;
}

async function call<T>(app: App, path: string, c: Call = {}): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = { ...c.headers };
  if (c.token !== undefined) headers.authorization = `Bearer ${c.token}`;
  let body: BodyInit | undefined = c.raw;
  if (c.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(c.body);
  }
  const res = await app.handle(
    new Request(BASE + path, { method: c.method ?? (body === undefined ? 'GET' : 'POST'), headers, body }),
    c.address ?? '10.0.0.1',
  );
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, body: (type.includes('json') ? await res.json() : await res.bytes()) as T };
}

async function join(app: App, name: string): Promise<JoinReply> {
  const r = await call<JoinReply>(app, '/join', { body: { name } });
  expect(r.status).toBe(201);
  return r.body;
}

function item(key: string, name = 'Brass Gizmo'): ItemMeta {
  return { key, name, shape: 15, colors: [0xaa8844, 0x334455, 0xffcc00], tier: 3, value: 120 };
}

const IRON_ORE = '00000000000000a1';
const COAL = '00000000000000a3';
function recipe(key: string): RecipeStep[] {
  return [
    { key: '1111111111111111', machine: 7, a: IRON_ORE, b: null },
    { key, machine: 11, a: '1111111111111111', b: COAL },
  ];
}

async function listGoods(app: App, token: string, key: string, requestId = 'goods-req-1'): Promise<Listing> {
  const r = await call<ListingReply>(app, '/listings', {
    token,
    body: { requestId, price: 500, lot: { kind: 'goods', item: item(key), recipe: recipe(key), amount: 20 } },
  });
  expect(r.status).toBe(201);
  return r.body.listing;
}

describe('world patents', () => {
  test('two simultaneous registrations of one key give one inventor', async () => {
    const path = dbFile();
    const one = makeApp(path);
    const two = makeApp(path);
    const a = await join(one, 'Ada Works');
    const b = await join(two, 'Babbage & Sons');
    const key = 'abcdef0123456789';
    const [ra, rb] = await Promise.all([
      call<RegisterReply>(one, '/patents', { token: a.token, body: item(key) }),
      call<RegisterReply>(two, '/patents', { token: b.token, body: item(key) }),
    ]);
    expect([ra.body.first, rb.body.first].filter(Boolean)).toHaveLength(1);
    expect(ra.body.patent.inventor).toEqual(rb.body.patent.inventor);
    expect([ra.status, rb.status].sort()).toEqual([200, 201]);

    const winner = ra.body.first ? a : b;
    const loser = ra.body.first ? b : a;
    expect((await call<{ patents: number }>(one, '/me', { token: winner.token })).body.patents).toBe(1);
    expect((await call<{ patents: number }>(one, '/me', { token: loser.token })).body.patents).toBe(0);

    const again = await call<RegisterReply>(one, '/patents', { token: loser.token, body: item(key, 'Renamed') });
    expect(again.body.first).toBe(false);
    expect(again.body.patent.item.name).toBe('Brass Gizmo');

    const feed = await call<{ item: ItemMeta }[]>(one, '/patents/recent');
    expect(feed.body.map((p) => p.item.key)).toEqual([key]);
  });

  test('upper-case keys are the same key', async () => {
    const app = makeApp();
    const a = await join(app, 'Ada Works');
    await call(app, '/patents', { token: a.token, body: item('ABCDEF0123456789') });
    const r = await call<RegisterReply>(app, '/patents', { token: a.token, body: item('abcdef0123456789') });
    expect(r.body.first).toBe(false);
  });
});

describe('market', () => {
  test('repeated and racing buys settle once', async () => {
    const app = makeApp();
    const seller = await join(app, 'Seller Mill');
    const buyer = await join(app, 'Buyer Forge');
    const other = await join(app, 'Other Forge');
    const listing = await listGoods(app, seller.token, '2222222222222222');

    const buys = await Promise.all(
      [0, 1, 2].map(() => call<BuyReply>(app, `/listings/${listing.id}/buy`, { token: buyer.token, method: 'POST' })),
    );
    const later = await call<BuyReply>(app, `/listings/${listing.id}/buy`, { token: buyer.token, method: 'POST' });
    const receipts = new Set([...buys, later].map((r) => r.body.receipt.id));
    expect(receipts.size).toBe(1);
    expect([...buys, later].filter((r) => r.status === 201)).toHaveLength(1);
    expect(later.body.receipt.money).toBe(-500);
    expect(later.body.receipt.deliver).toMatchObject({ kind: 'goods', amount: 20 });

    const lost = await call<{ error: string }>(app, `/listings/${listing.id}/buy`, { token: other.token, method: 'POST' });
    expect(lost.status).toBe(409);

    const sellerMail = await call<Mailbox>(app, '/mail', { token: seller.token });
    expect(sellerMail.body.pending).toHaveLength(1);
    expect(sellerMail.body.pending[0]).toMatchObject({ kind: 'payment', money: 500, deliver: null, counterparty: 'Buyer Forge' });
    expect((await call<Mailbox>(app, '/mail', { token: buyer.token })).body.pending).toHaveLength(1);
    expect((await call<Mailbox>(app, '/mail', { token: other.token })).body.pending).toHaveLength(0);
  });

  test('repeated and racing acknowledges collect once', async () => {
    const app = makeApp();
    const seller = await join(app, 'Seller Mill');
    const buyer = await join(app, 'Buyer Forge');
    const listing = await listGoods(app, seller.token, '2222222222222222');
    await call(app, `/listings/${listing.id}/buy`, { token: buyer.token, method: 'POST' });
    const payment = (await call<Mailbox>(app, '/mail', { token: seller.token })).body.pending[0]!;

    const acks = await Promise.all(
      [0, 1, 2].map(() => call<AckReply>(app, `/mail/${payment.id}/ack`, { token: seller.token, method: 'POST' })),
    );
    const repeat = await call<AckReply>(app, `/mail/${payment.id}/ack`, { token: seller.token, method: 'POST' });
    expect([...acks, repeat].filter((r) => r.body.first)).toHaveLength(1);
    expect([...acks, repeat].every((r) => r.status === 200 && r.body.mail.id === payment.id)).toBe(true);

    const box = await call<Mailbox>(app, '/mail', { token: seller.token });
    expect(box.body.pending).toHaveLength(0);
    expect(box.body.recent.map((m) => m.id)).toEqual([payment.id]);

    const stranger = await call(app, `/mail/${payment.id}/ack`, { token: buyer.token, method: 'POST' });
    expect(stranger.status).toBe(404);
  });

  test('cancel and buy race: exactly one wins, escrow comes back once', async () => {
    const app = makeApp();
    const seller = await join(app, 'Seller Mill');
    const buyer = await join(app, 'Buyer Forge');
    const listing = await listGoods(app, seller.token, '2222222222222222');
    const [cancel, buy] = await Promise.all([
      call<ListingReply>(app, `/listings/${listing.id}/cancel`, { token: seller.token, method: 'POST' }),
      call<BuyReply>(app, `/listings/${listing.id}/buy`, { token: buyer.token, method: 'POST' }),
    ]);
    expect([cancel.status === 200, buy.status === 201].filter(Boolean)).toHaveLength(1);
    const again = await call<ListingReply>(app, `/listings/${listing.id}/cancel`, { token: seller.token, method: 'POST' });
    const box = (await call<Mailbox>(app, '/mail', { token: seller.token })).body.pending;
    expect(box).toHaveLength(1);
    if (cancel.status === 200) {
      expect(again.body.repeat).toBe(true);
      expect(box[0]).toMatchObject({ kind: 'return', money: 0, deliver: { kind: 'goods', amount: 20 } });
    } else {
      expect(again.status).toBe(409);
      expect(box[0]!.kind).toBe('payment');
    }
  });

  test('a repeated create with one request id makes one listing', async () => {
    const app = makeApp();
    const seller = await join(app, 'Seller Mill');
    const body = { requestId: 'machine-req-1', price: 900, lot: { kind: 'machine', machine: 14, amount: 2 } };
    const [x, y] = await Promise.all([
      call<ListingReply>(app, '/listings', { token: seller.token, body }),
      call<ListingReply>(app, '/listings', { token: seller.token, body }),
    ]);
    expect(x.body.listing.id).toBe(y.body.listing.id);
    expect([x.body.repeat, y.body.repeat].sort()).toEqual([false, true]);
    expect((await call<Listing[]>(app, '/listings/mine', { token: seller.token })).body).toHaveLength(1);
  });

  test('a license can only be listed by its world inventor and sells many times', async () => {
    const app = makeApp();
    const inventor = await join(app, 'Ada Works');
    const rival = await join(app, 'Babbage & Sons');
    const third = await join(app, 'Cogsworth Ltd');
    const key = '3333333333333333';
    await call(app, '/patents', { token: inventor.token, body: item(key) });
    const lot = { kind: 'license', key, recipe: recipe(key) };

    const stolen = await call<{ error: string }>(app, '/listings', { token: rival.token, body: { requestId: 'license-r1', price: 50, lot } });
    expect(stolen.status).toBe(403);
    const unknown = { kind: 'license', key: '4444444444444444', recipe: recipe('4444444444444444') };
    expect((await call(app, '/listings', { token: rival.token, body: { requestId: 'license-r2', price: 50, lot: unknown } })).status).toBe(403);

    const ok = await call<ListingReply>(app, '/listings', { token: inventor.token, body: { requestId: 'license-i1', price: 50, lot } });
    expect(ok.status).toBe(201);
    expect(ok.body.listing.lot).toMatchObject({ kind: 'license', item: { key, name: 'Brass Gizmo' } });
    const twice = await call(app, '/listings', { token: inventor.token, body: { requestId: 'license-i2', price: 60, lot } });
    expect(twice.status).toBe(409);

    const id = ok.body.listing.id;
    for (const t of [rival.token, third.token, rival.token]) await call(app, `/listings/${id}/buy`, { token: t, method: 'POST' });
    const mine = (await call<Listing[]>(app, '/listings/mine', { token: inventor.token })).body[0]!;
    expect(mine).toMatchObject({ status: 'open', sales: 2 });
    expect((await call<Mailbox>(app, '/mail', { token: inventor.token })).body.pending).toHaveLength(2);
    expect((await call(app, `/listings/${id}/buy`, { token: inventor.token, method: 'POST' })).status).toBe(403);
  });

  test('browse hides recipes and filters by kind and search', async () => {
    const app = makeApp();
    const seller = await join(app, 'Seller Mill');
    await listGoods(app, seller.token, '2222222222222222');
    await call(app, '/listings', { token: seller.token, body: { requestId: 'machine-req-1', price: 9, lot: { kind: 'machine', machine: 14, amount: 1 } } });
    const all = await call<Listing[]>(app, '/listings');
    expect(all.body).toHaveLength(2);
    expect(all.body.every((l) => l.lot.kind === 'machine' || l.lot.recipe.length === 0)).toBe(true);
    expect((await call<Listing[]>(app, '/listings?kind=machine')).body).toHaveLength(1);
    expect((await call<Listing[]>(app, '/listings?q=steam')).body).toHaveLength(1);
    expect((await call<Listing[]>(app, '/listings?q=gizmo')).body).toHaveLength(1);
    expect((await call<Listing[]>(app, '/listings?q=seller')).body).toHaveLength(2);
    const goods = all.body.find((l) => l.lot.kind === 'goods')!;
    const detail = await call<Listing>(app, `/listings/${goods.id}`);
    expect(detail.body.lot).toMatchObject({ kind: 'goods', recipe: recipe('2222222222222222') });
    expect((await call(app, '/listings/999')).status).toBe(404);
  });
});

describe('refusals', () => {
  test('bad tokens are refused', async () => {
    const app = makeApp();
    await join(app, 'Ada Works');
    const fake = 'A'.repeat(43);
    expect((await call(app, '/me', { token: fake })).status).toBe(401);
    expect((await call(app, '/me', { token: 'short' })).status).toBe(401);
    expect((await call(app, '/me', { headers: { authorization: 'Basic abc' } })).status).toBe(401);
    expect((await call(app, '/me')).status).toBe(401);
    expect((await call(app, '/listings', { token: fake })).status).toBe(401);
    expect((await call(app, '/patents', { token: fake, body: item('abcdef0123456789') })).status).toBe(401);
  });

  test('oversized bodies are refused', async () => {
    const app = makeApp();
    const a = await join(app, 'Ada Works');
    const big = { name: 'x'.repeat(70_000) };
    expect((await call(app, '/join', { body: big })).status).toBe(413);

    const tooBig = new Uint8Array(2 * 1024 * 1024 + 1);
    const snap = { method: 'PUT', token: a.token, headers: { 'content-type': 'application/octet-stream' } };
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: tooBig })).status).toBe(413);

    // A streamed body has no Content-Length; the limit still applies while reading.
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 3; i++) c.enqueue(new Uint8Array(1024 * 1024));
        c.close();
      },
    });
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: stream })).status).toBe(413);
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: new Uint8Array(2 * 1024 * 1024) })).status).toBe(200);
  });

  test('malformed keys and inputs are refused', async () => {
    const app = makeApp();
    const a = await join(app, 'Ada Works');
    for (const key of ['abc', 'abcdef012345678g', 'abcdef01234567890', '', 12345, null]) {
      const r = await call<{ error: string }>(app, '/patents', { token: a.token, body: { ...item('0000000000000000'), key } });
      expect(r.status).toBe(400);
    }
    const bad = [
      { ...item('abcdef0123456789'), shape: 99 },
      { ...item('abcdef0123456789'), colors: [1, 2] },
      { ...item('abcdef0123456789'), name: 'bad\u0000name' },
      { ...item('abcdef0123456789'), tier: 1.5 },
    ];
    for (const body of bad) expect((await call(app, '/patents', { token: a.token, body })).status).toBe(400);

    const lot = (recipe: unknown) => ({ requestId: 'goods-req-9', price: 5, lot: { kind: 'goods', item: item('2222222222222222'), recipe, amount: 1 } });
    const broken = [
      [{ key: '2222222222222222', machine: 7, a: 'zz', b: null }],
      [{ key: '1111111111111111', machine: 7, a: IRON_ORE, b: null }],
      [{ key: '2222222222222222', machine: 99, a: IRON_ORE, b: null }],
      [{ key: '2222222222222222', machine: 7, a: '2222222222222222', b: null }],
    ];
    for (const r of broken) expect((await call(app, '/listings', { token: a.token, body: lot(r) })).status).toBe(400);
    expect((await call(app, '/listings', { token: a.token, body: { ...lot([]), price: 0 } })).status).toBe(400);
    expect((await call(app, '/listings', { token: a.token, body: { ...lot([]), price: 2e9 } })).status).toBe(400);
    expect((await call(app, '/listings/abc/buy', { token: a.token, method: 'POST' })).status).toBe(400);
    expect((await call(app, '/join', { raw: '{"name":', headers: { 'content-type': 'application/json' } })).status).toBe(400);
    expect((await call(app, '/join', { raw: 'name=x', headers: { 'content-type': 'text/plain' } })).status).toBe(415);
  });

  test('factory names follow the rules and are unique regardless of case', async () => {
    const app = makeApp();
    await join(app, 'Ada  Works');
    for (const name of ['ADA WORKS', 'ａｄａ works']) expect((await call(app, '/join', { body: { name } })).status).toBe(409);
    for (const name of ['ab', 'x'.repeat(25), '<script>', ' -lead', 'trail-', 42]) {
      expect((await call(app, '/join', { body: { name } })).status).toBe(400);
    }
    expect((await call<JoinReply>(app, '/join', { body: { name: "O'Brien & Co." } })).status).toBe(201);
  });

  test('origins outside the allowlist are refused, allowed ones get CORS headers', async () => {
    const app = makeApp();
    const evil = await app.handle(new Request(`${BASE}/health`, { headers: { origin: 'https://evil.example' } }), '1.1.1.1');
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await app.handle(new Request(`${BASE}/join`, { method: 'OPTIONS', headers: { origin: ORIGIN } }), '1.1.1.1');
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  test('rate limits per address, per token, for joins and for snapshots', async () => {
    const app = makeApp(dbFile(), { perAddress: 5, perToken: 3, joinsPerAddress: 1 });
    const a = await join(app, 'Ada Works');
    expect((await call(app, '/join', { body: { name: 'Second Mill' } })).status).toBe(429);
    for (let i = 0; i < 3; i++) await call(app, '/health', { address: '9.9.9.9' });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await call(app, '/health', { address: '9.9.9.9' })).status);
    expect(statuses).toEqual([200, 200, 429]);

    const mine: number[] = [];
    for (let i = 0; i < 4; i++) mine.push((await call(app, '/me', { token: a.token, address: `8.8.8.${i}` })).status);
    expect(mine).toEqual([200, 200, 200, 429]);

    clock += 61_000;
    const snap = { method: 'PUT', token: a.token, headers: { 'content-type': 'application/octet-stream' }, address: '7.7.7.7' };
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: new Uint8Array([1, 2, 3]) })).status).toBe(200);
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: new Uint8Array([1, 2, 3]), address: '7.7.7.8' })).status).toBe(429);
    clock += 61_000;
    expect((await call(app, '/factories/me/snapshot', { ...snap, raw: new Uint8Array([4]), address: '7.7.7.9' })).status).toBe(200);
  });
});

describe('factories', () => {
  test('likes count once per visitor, never for yourself', async () => {
    const app = makeApp();
    const owner = await join(app, 'Ada Works');
    const v1 = await join(app, 'Visitor One');
    const v2 = await join(app, 'Visitor Two');
    const id = owner.factory.id;
    const likes = await Promise.all(
      [v1, v1, v1, v2].map((v) => call<LikeReply>(app, `/factories/${id}/like`, { token: v.token, method: 'POST' })),
    );
    expect(likes.every((r) => r.status === 200 && r.body.liked)).toBe(true);
    expect((await call<{ likes: number }>(app, '/me', { token: owner.token })).body.likes).toBe(2);
    expect((await call(app, `/factories/${id}/like`, { token: owner.token, method: 'POST' })).status).toBe(403);
    expect((await call(app, '/factories/999/like', { token: v1.token, method: 'POST' })).status).toBe(404);
  });

  test('shared factories can be listed, searched and downloaded', async () => {
    const app = makeApp();
    const a = await join(app, 'Ada Works');
    const b = await join(app, 'Babbage & Sons');
    const snap = { method: 'PUT', headers: { 'content-type': 'application/octet-stream' } };
    await call(app, '/factories/me/snapshot', { ...snap, token: a.token, raw: new Uint8Array([7, 8, 9]) });
    clock += 1;
    await call(app, '/factories/me/snapshot', { ...snap, token: b.token, raw: new Uint8Array([1]) });
    await call(app, '/patents', { token: a.token, body: item('abcdef0123456789') });

    const newest = await call<Factory[]>(app, '/factories', { token: a.token });
    expect(newest.body.map((f) => f.name)).toEqual(['Babbage & Sons', 'Ada Works']);
    expect(newest.body[1]).toMatchObject({ mine: true, snapshotBytes: 3 });
    expect((await call<Factory[]>(app, '/factories?sort=patents')).body[0]!.name).toBe('Ada Works');
    expect((await call<Factory[]>(app, '/factories?q=babb')).body).toHaveLength(1);
    expect((await call(app, '/factories?sort=likes')).status).toBe(400);

    const bytes = await call<Uint8Array>(app, `/factories/${a.factory.id}/snapshot`);
    expect([...bytes.body]).toEqual([7, 8, 9]);
    const c = await join(app, 'Cogsworth Ltd');
    expect((await call(app, `/factories/${c.factory.id}/snapshot`)).status).toBe(404);
  });
});
