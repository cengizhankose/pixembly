import { SQL } from 'bun';
import { beforeEach, describe, expect, test } from 'bun:test';
import { cleanContext, createApp, normalEmail, type Asset } from '../app';
import { seal, unseal } from '../auth';
import { Store } from '../store';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to an empty Postgres database');
const sql = new SQL(url, { prepare: false });
const store = new Store(sql);
await store.migrate();
await store.migrate(); // twice: every start runs it

const file = (text: string, type: string): Asset => ({ body: new TextEncoder().encode(text), gzip: null, type });
const assets = new Map([
  ['/index.html', file('<title>game</title>', 'text/html')],
  ['/pixembly.wasm', file('engine', 'application/wasm')],
  ['/inbox.html', file('inbox', 'text/html')],
  ['/inbox.js', file('js', 'text/javascript')],
  ['/privacy.html', file('privacy', 'text/html')],
]);
const make = (s: Store = store) => createApp({ store: s, assets, secret: 'test-secret', inboxPassword: 'open sesame', secure: true });
let app = make();
let jar = '';

async function call(path: string, body?: unknown, headers: Record<string, string> = {}, address = '1.1.1.1'): Promise<Response> {
  const res = await app(
    new Request(`https://game.test${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { host: 'game.test', cookie: jar, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    address,
  );
  const set = res.headers.get('set-cookie');
  if (set) jar = set.split(';')[0]!;
  return res;
}

beforeEach(async () => {
  await sql`truncate players, feedback restart identity`;
  app = make();
  jar = '';
});

describe('the gate', () => {
  test('no engine without an address, and as often as you like with one', async () => {
    expect((await call('/')).status).toBe(200);
    expect((await call('/pixembly.wasm')).status).toBe(401);
    expect(await (await call('/api/session')).json()).toEqual({ email: null });
    const res = await call('/api/join', { email: '  Ada@Example.com ', news: false });
    expect(await res.json()).toEqual({ email: 'ada@example.com' });
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Lax; Secure/);
    for (let i = 0; i < 3; i++) expect((await call('/pixembly.wasm')).status).toBe(200);
    expect((await call('/pixembly.wasm')).headers.get('cache-control')).toBe('private, no-cache');
    expect(await (await call('/api/session')).json()).toEqual({ email: 'ada@example.com' });
    await call('/api/leave', {});
    expect((await call('/pixembly.wasm')).status).toBe(401);
  });

  test('a forged, borrowed or outdated cookie opens nothing', async () => {
    for (const c of ['1', '1~YQ.9999999999999.x', seal('other', 'player', '1~YQ', 9e15), seal('test-secret', 'inbox', '1~YQ', 9e15), seal('test-secret', 'player', '1~YQ', 1)]) {
      jar = `pixembly=${c}`;
      expect((await call('/pixembly.wasm')).status).toBe(401);
    }
    jar = `pixembly_inbox=${seal('test-secret', 'player', 'owner', 9e15)}`;
    expect((await call('/inbox/data')).status).toBe(401);
    expect(unseal('s', 'player', seal('s', 'player', '7', 100), 99)).toBe('7');
  });

  test('one address is one player, and coming back keeps the news choice', async () => {
    await call('/api/join', { email: 'a@b.co', news: true });
    await call('/api/join', { email: 'A@B.co', news: false });
    const { players } = await store.inbox();
    expect(players.map((p) => [p.email, p.news])).toEqual([['a@b.co', true]]);
  });

  test('addresses', () => {
    for (const ok of ['a@b.co', "o'neil+x@mail.example.org", 'ömer@example.com']) expect(normalEmail(ok)).toBe(ok);
    for (const no of ['', 'a', 'a@b', '@b.co', 'a b@c.co', 'a@b..co', 'a@-b.co', 'a@b.co>', `${'x'.repeat(250)}@b.co`, 5, null]) expect(normalEmail(no)).toBeNull();
  });

  test('joined players can load the game while storage is down', async () => {
    await call('/api/join', { email: 'a@b.co', news: false });
    app = make(new Store(new SQL('postgres://nobody@127.0.0.1:1/none', { connectionTimeout: 1 })));
    expect(await (await call('/api/session')).json()).toEqual({ email: 'a@b.co' });
    expect((await call('/pixembly.wasm')).status).toBe(200);
    const res = await call('/api/join', { email: 'c@d.co', news: false });
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('c@d.co');
  });
});

describe('feedback', () => {
  test('arrives with its sender and only the known context', async () => {
    await call('/api/join', { email: 'a@b.co', news: false });
    const text = '<img src=x onerror=alert(1)>\nsecond line';
    expect((await call('/api/feedback', { kind: 'bug', text, context: { screen: 'game', charter: 3, minutes: 12.4, evil: 'x' } })).status).toBe(204);
    const [f] = (await store.inbox()).feedback;
    expect(f).toMatchObject({ email: 'a@b.co', kind: 'bug', text, done_at: null });
    expect(f!.context).toMatchObject({ screen: 'game', charter: 3, minutes: 12, inventions: null });
    expect(f!.context).not.toHaveProperty('evil');
  });

  test('refuses strangers, empty and huge letters, odd kinds, and floods', async () => {
    const good = { kind: 'idea', text: 'trains', context: {} };
    expect((await call('/api/feedback', good)).status).toBe(401);
    await call('/api/join', { email: 'a@b.co', news: false });
    for (const bad of [{ ...good, text: '  ' }, { ...good, text: 'x'.repeat(4001) }, { ...good, kind: 'spam' }, { ...good, text: 5 }]) {
      expect((await call('/api/feedback', bad)).status).toBe(400);
    }
    expect((await call('/api/feedback', { ...good, text: 'x'.repeat(40_000) })).status).toBe(413);
    for (let i = 0; i < 10; i++) expect((await call('/api/feedback', good)).status).toBe(204);
    expect((await call('/api/feedback', good)).status).toBe(429);
    expect(cleanContext('nonsense', 'agent').screen).toBe('title');
  });

  test('other sites cannot post', async () => {
    expect((await call('/api/join', { email: 'a@b.co' }, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await call('/api/join', { email: 'a@b.co' }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await call('/api/join', { email: 'a@b.co' }, { origin: 'https://game.test' })).status).toBe(200);
  });
});

describe('the inbox', () => {
  test('needs the password, then reads, closes and forgets', async () => {
    await call('/api/join', { email: 'a@b.co', news: false });
    await call('/api/feedback', { kind: 'hello', text: 'hi', context: {} });
    expect((await call('/inbox/data')).status).toBe(401);
    expect((await call('/inbox/forget', { id: 1 })).status).toBe(401);
    expect((await call('/inbox/login', { password: 'wrong' })).status).toBe(401);
    expect((await call('/inbox/login', { password: 'open sesame' })).status).toBe(204);
    await call('/inbox/done', { id: 1, done: true });
    const seen = (await (await call('/inbox/data')).json()) as { feedback: { done_at: string | null }[] };
    expect(seen.feedback[0]!.done_at).not.toBeNull();
    expect((await call('/inbox/forget', { id: 1 })).status).toBe(204);
    expect(await store.inbox()).toEqual({ feedback: [], players: [] });
  });

  test('stops guessing', async () => {
    for (let i = 0; i < 100; i++) await call('/inbox/login', { password: 'guess' }, {}, `10.0.0.${i}`);
    expect((await call('/inbox/login', { password: 'open sesame' })).status).toBe(429);
  });
});

test('nothing outside the site is served', async () => {
  for (const p of ['/inbox.html', '/server.ts', '/assets/../inbox.js', '/nope', '/assets/nope.js']) expect((await call(p)).status).toBe(404);
});
