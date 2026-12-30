import { SQL } from 'bun';
import { beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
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
  await sql`truncate players, feedback, visits, events restart identity`;
  app = make();
  jar = '';
});

describe('the online count', () => {
  const online = async () => (await (await call('/api/online')).json()).online;

  test('counts each player once, and only players', async () => {
    expect((await call('/api/online')).status).toBe(401);
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
    expect(await online()).toBe(1);
    expect(await online()).toBe(1);
    await call('/api/join', { email: 'b@b.co', news: false, track: false });
    expect(await online()).toBe(2);
  });

  test('a player drops out by leaving, or by going quiet', async () => {
    try {
      const start = Date.now();
      await call('/api/join', { email: 'a@b.co', news: false, track: false });
      const a = jar;
      await online();
      await call('/api/join', { email: 'b@b.co', news: false, track: false });
      const b = jar;
      expect(await online()).toBe(2);
      await call('/api/leave', {});
      jar = a;
      expect(await online()).toBe(1);
      jar = b;
      expect(await online()).toBe(2);
      setSystemTime(start + 90_000);
      expect(await online()).toBe(2);
      setSystemTime(start + 150_000);
      expect(await online()).toBe(1);
    } finally {
      setSystemTime();
    }
  });
});

describe('the gate', () => {
  test('no engine without an address, and as often as you like with one', async () => {
    expect((await call('/')).status).toBe(200);
    expect((await call('/pixembly.wasm')).status).toBe(401);
    expect(await (await call('/api/session')).json()).toEqual({ email: null, track: null });
    const res = await call('/api/join', { email: '  Ada@Example.com ', news: false, track: false });
    expect(await res.json()).toEqual({ email: 'ada@example.com', track: false });
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Lax; Secure/);
    for (let i = 0; i < 3; i++) expect((await call('/pixembly.wasm')).status).toBe(200);
    expect((await call('/pixembly.wasm')).headers.get('cache-control')).toBe('private, no-cache');
    expect(await (await call('/api/session')).json()).toEqual({ email: 'ada@example.com', track: false });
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
    await call('/api/join', { email: 'a@b.co', news: true, track: false });
    await call('/api/join', { email: 'A@B.co', news: false, track: false });
    const { players } = await store.inbox();
    expect(players.map((p) => [p.email, p.news])).toEqual([['a@b.co', true]]);
  });

  test('addresses', () => {
    for (const ok of ['a@b.co', "o'neil+x@mail.example.org", 'ömer@example.com']) expect(normalEmail(ok)).toBe(ok);
    for (const no of ['', 'a', 'a@b', '@b.co', 'a b@c.co', 'a@b..co', 'a@-b.co', 'a@b.co>', `${'x'.repeat(250)}@b.co`, 5, null]) expect(normalEmail(no)).toBeNull();
  });

  test('joined players can load the game while storage is down', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
    app = make(new Store(new SQL('postgres://nobody@127.0.0.1:1/none', { connectionTimeout: 1 })));
    expect(await (await call('/api/session')).json()).toEqual({ email: 'a@b.co', track: null });
    expect((await call('/pixembly.wasm')).status).toBe(200);
    const res = await call('/api/join', { email: 'c@d.co', news: false, track: false });
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('c@d.co');
  });
});

describe('feedback', () => {
  test('arrives with its sender and only the known context', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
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
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
    for (const bad of [{ ...good, text: '  ' }, { ...good, text: 'x'.repeat(4001) }, { ...good, kind: 'spam' }, { ...good, text: 5 }]) {
      expect((await call('/api/feedback', bad)).status).toBe(400);
    }
    expect((await call('/api/feedback', { ...good, text: 'x'.repeat(40_000) })).status).toBe(413);
    for (let i = 0; i < 10; i++) expect((await call('/api/feedback', good)).status).toBe(204);
    expect((await call('/api/feedback', good)).status).toBe(429);
    expect(cleanContext('nonsense', { agent: 'x' }).screen).toBe('title');
  });

  test('other sites cannot post', async () => {
    expect((await call('/api/join', { email: 'a@b.co', track: false }, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await call('/api/join', { email: 'a@b.co', track: false }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await call('/api/join', { email: 'a@b.co', track: false }, { origin: 'https://game.test' })).status).toBe(200);
  });
});

describe('the inbox', () => {
  test('needs the password, then reads, closes and forgets', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
    await call('/api/feedback', { kind: 'hello', text: 'hi', context: {} });
    expect((await call('/inbox/data')).status).toBe(401);
    expect((await call('/inbox/forget', { id: 1 })).status).toBe(401);
    expect((await call('/inbox/login', { password: 'wrong' })).status).toBe(401);
    expect((await call('/inbox/login', { password: 'open sesame' })).status).toBe(204);
    await call('/inbox/done', { id: 1, done: true });
    const seen = (await (await call('/inbox/data')).json()) as { feedback: { done_at: string | null }[] };
    expect(seen.feedback[0]!.done_at).not.toBeNull();
    expect((await call('/inbox/forget', { id: 1 })).status).toBe(204);
    expect(await store.inbox()).toMatchObject({ feedback: [], players: [], visits: [] });
  });

  test('stops guessing', async () => {
    for (let i = 0; i < 100; i++) await call('/inbox/login', { password: 'guess' }, {}, `10.0.0.${i}`);
    expect((await call('/inbox/login', { password: 'open sesame' })).status).toBe(429);
  });
});

describe('play history', () => {
  const VISIT = '0b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b';
  const OTHER = '1b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
  const track = (b: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
    call('/api/track', { visit: VISIT, since: 1000, away: 0, context: { screen: 'game', charter: 1 }, seconds: 10, events: [{ n: 0, name: 'factory', value: 'new', ago: 500 }], ...b }, headers);
  const many = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ n: from + i, name: 'invention', value: `Item ${from + i}`, ago: 0 }));
  const owner = async () => {
    const mine = jar;
    jar = '';
    await call('/inbox/login', { password: 'open sesame' });
    const data = (await (await call('/inbox/data')).json()) as {
      visits: { email: string; seconds: number; count: number; live: boolean; events: [string, string | null, string][]; context: Record<string, unknown> }[];
      players: { email: string; track: boolean | null; visits: number }[];
      summary: { visits: number; players: number; median: number | null; finished: number[] };
    };
    jar = mine;
    return data;
  };
  const count = async () => {
    const [row] = await sql`select (select count(*)::int from visits) as visits, (select count(*)::int from events) as events`;
    return row as { visits: number; events: number };
  };

  test('without a yes nothing is kept', async () => {
    expect((await track()).status).toBe(401);
    await call('/api/join', { email: 'a@b.co', news: false, track: false });
    expect((await track()).status).toBe(403);
    expect(await count()).toEqual({ visits: 0, events: 0 });
  });

  test('with a yes it reaches the inbox, one visit that grows and never shrinks', async () => {
    const res = await call('/api/join', { email: 'a@b.co', news: false, track: true });
    expect(await res.json()).toEqual({ email: 'a@b.co', track: true });
    expect(await (await call('/api/session')).json()).toEqual({ email: 'a@b.co', track: true });
    expect((await track({}, { 'user-agent': IPHONE })).status).toBe(204);
    const later = [{ n: 1, name: 'charter', value: 1, ago: 0 }, { n: 2, name: 'invention', value: 'Wicker Clay Pot', ago: 0 }];
    expect((await track({ seconds: 40, events: later })).status).toBe(204);
    expect((await track({ seconds: 5, events: [{ n: 3, name: 'panel', value: 'patents', ago: 0 }] })).status).toBe(204);
    const { visits, players, summary } = await owner();
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ email: 'a@b.co', seconds: 40, count: 4, live: true });
    expect(visits[0]!.events.map(([name, value]) => [name, value])).toEqual([
      ['factory', 'new'],
      ['charter', '1'],
      ['invention', 'Wicker Clay Pot'],
      ['panel', 'patents'],
    ]);
    expect(players[0]).toMatchObject({ track: true, visits: 1 });
    expect(summary).toEqual({ visits: 1, players: 1, median: 40, finished: [1, 0, 0, 0, 0, 0, 0, 0, 0] });
  });

  test('a visit keeps the browser and system, never the whole user agent', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track({}, { 'user-agent': IPHONE });
    const [v] = await sql`select context from visits`;
    expect(v.context.browser).toBe('Safari 18 · iPhone');
    expect(v.context).not.toHaveProperty('agent');
    expect(JSON.stringify(v.context)).not.toContain('Mozilla');
  });

  test('the latest context is kept, unless it has no charter and the stored one has', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    const context = async () => (await sql`select context from visits`)[0].context;
    await track({ context: { screen: 'game', charter: 2, minutes: 5 } });
    await track({ context: { screen: 'title' } });
    expect(await context()).toMatchObject({ screen: 'game', charter: 2, minutes: 5 });
    await track({ context: { screen: 'game', charter: 3, minutes: 9, inventions: 4 } });
    expect(await context()).toMatchObject({ screen: 'game', charter: 3, minutes: 9, inventions: 4 });
    await track({ visit: OTHER, context: { screen: 'title' } });
    await track({ visit: OTHER, context: { screen: 'game', charter: 1 } });
    expect((await sql`select context from visits where client = ${OTHER}::uuid`)[0].context).toMatchObject({ charter: 1 });
  });

  test('the visit ends when the page was last in use, however late the request', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track({ since: 7_200_000, away: 3_600_000 });
    await call('/inbox/login', { password: 'open sesame' });
    const [v] = (await (await call('/inbox/data')).json()).visits;
    expect(Math.round((Date.now() - Date.parse(v.seen_at)) / 60_000)).toBe(60);
    expect(v.live).toBe(false);
  });

  test('the visit starts at the greater of since and the oldest event', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    const age = async (visit: string) => (await sql`select extract(epoch from now() - started_at)::int as age from visits where client = ${visit}::uuid`)[0].age;
    await track({ since: 60_000, events: [{ n: 0, name: 'factory', value: 'new', ago: 5000 }] });
    expect(await age(VISIT)).toBe(60);
    await track({ visit: OTHER, since: 1000, events: [{ n: 0, name: 'factory', value: 'new', ago: 120_000 }] });
    expect(await age(OTHER)).toBe(120);
    // A later request never moves the start forward.
    await track({ since: 0, events: [] });
    expect(await age(VISIT)).toBe(60);
  });

  test('an event sent twice is kept once', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track({ events: many(0, 3) });
    await track({ events: many(0, 3) });
    await track({ events: many(1, 5) });
    await track({ events: [...many(5, 6), ...many(5, 6)] });
    expect(await count()).toEqual({ visits: 1, events: 6 });
    expect((await owner()).visits[0]!.count).toBe(6);
  });

  test('saying no deletes what was kept, and yes again starts afresh', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track();
    expect((await call('/api/consent', { track: 'no' })).status).toBe(400);
    expect((await call('/api/consent', { track: false })).status).toBe(204);
    expect(await count()).toEqual({ visits: 0, events: 0 });
    expect((await track()).status).toBe(403);
    expect(await (await call('/api/session')).json()).toEqual({ email: 'a@b.co', track: false });
    expect((await call('/api/consent', { track: true })).status).toBe(204);
    expect((await track()).status).toBe(204);
    jar = '';
    expect((await call('/api/consent', { track: true })).status).toBe(401);
  });

  test('joining again with no deletes the history and takes nothing new', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track();
    await call('/api/join', { email: 'b@b.co', news: false, track: true });
    await track();
    expect(await (await call('/api/join', { email: 'a@b.co', news: false, track: false })).json()).toEqual({ email: 'a@b.co', track: false });
    expect((await track({ seconds: 99 })).status).toBe(403);
    expect((await owner()).visits.map((v) => v.email)).toEqual(['b@b.co']);
  });

  test('a page from before the question leaves the choice and the history alone', async () => {
    expect(await (await call('/api/join', { email: 'a@b.co', news: false })).json()).toEqual({ email: 'a@b.co', track: null });
    await call('/api/consent', { track: true });
    await track();
    expect(await (await call('/api/join', { email: 'a@b.co', news: false })).json()).toEqual({ email: 'a@b.co', track: true });
    expect(await count()).toEqual({ visits: 1, events: 1 });
  });

  test("one player cannot write into another's visit", async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track({ seconds: 10 });
    await call('/api/join', { email: 'b@b.co', news: false, track: true });
    await track({ seconds: 500, events: [{ n: 0, name: 'won', value: null, ago: 0 }] });
    const { visits } = await owner();
    expect(visits.map((v) => [v.email, v.seconds, v.events.map((e) => e[0])])).toEqual([
      ['b@b.co', 500, ['won']],
      ['a@b.co', 10, ['factory']],
    ]);
  });

  test('refuses anything malformed', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    const event = { n: 0, name: 'factory', value: 'new', ago: 0 };
    for (const bad of [
      { visit: 'not-a-uuid' },
      { visit: 5 },
      { since: undefined },
      { since: '10' },
      { since: null },
      { away: undefined },
      { away: '10' },
      { seconds: -1 },
      { seconds: 1.5 },
      { seconds: '10' },
      { events: 'x' },
      { events: Array(51).fill(event) },
      { events: [null] },
      { events: [{ ...event, n: undefined }] },
      { events: [{ ...event, n: -1 }] },
      { events: [{ ...event, n: 1.5 }] },
      { events: [{ ...event, n: 1_000_001 }] },
      { events: [{ ...event, n: '1' }] },
      { events: [{ ...event, name: 'teleport' }] },
      { events: [{ ...event, name: 'toString' }] },
      { events: [{ ...event, value: 'old' }] },
      { events: [{ ...event, name: 'charter', value: 2.5 }] },
      { events: [{ ...event, name: 'charter', value: '2' }] },
      { events: [{ ...event, name: 'invention', value: 'x'.repeat(81) }] },
      { events: [{ ...event, name: 'invention', value: '' }] },
      { events: [{ ...event, name: 'won', value: 'yes' }] },
      { events: [{ ...event, name: 'panel', value: 'cellar' }] },
      { events: [{ ...event, ago: 'soon' }] },
      { events: [{ ...event, ago: null }] },
    ]) {
      expect((await track(bad)).status).toBe(400);
    }
    expect(await count()).toEqual({ visits: 0, events: 0 });
    // Out of range but well formed: clamped.
    expect((await track({ since: 1e12, seconds: 10 ** 9, events: [{ ...event, ago: 1e12 }] })).status).toBe(204);
    const [v] = await sql`select seconds, extract(epoch from now() - started_at)::int as age from visits`;
    expect(v).toEqual({ seconds: 86_400, age: 86_400 });
  });

  test('a visit keeps at most 2000 events, counting only those really kept', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    for (let i = 0; i < 1950; i += 50) expect((await track({ events: many(i, i + 50) })).status).toBe(204);
    await track({ events: many(1900, 1950) }); // all already kept
    await track({ events: many(1950, 1990) });
    expect(await count()).toEqual({ visits: 1, events: 1990 });
    await track({ events: many(1980, 2030) }); // 10 known, room for 10 of the 40 new
    expect((await track({ events: many(2030, 2080) })).status).toBe(204);
    expect(await count()).toEqual({ visits: 1, events: 2000 });
    const [v] = await sql`select events, (select max(n) from events) as last from visits`;
    expect(v).toEqual({ events: 2000, last: 1999 });
  });

  test('the summary counts how far the week\'s players ever got', async () => {
    const visit = async (email: string, client: string, seconds: number, charters: number[], won = false) => {
      await call('/api/join', { email, news: false, track: true });
      const events = charters.map((c, n) => ({ n, name: 'charter', value: c, ago: 0 }));
      if (won) events.push({ n: events.length, name: 'won', value: null as unknown as number, ago: 0 });
      await track({ visit: client, seconds, events });
    };
    await visit('a@b.co', VISIT, 10, [1, 2, 3]);
    await visit('b@b.co', OTHER, 99, [1, 5]);
    await visit('b@b.co', '2b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b', 20, []);
    await visit('c@b.co', '3b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b', 30, [], true);
    await visit('d@b.co', '4b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b', 50, [1, 2, 3, 4, 5, 6, 7, 8]);
    // b's furthest visit and all of d are older than a week: b still counts with charter 5, d not at all.
    await sql`update visits set started_at = now() - interval '10 days', seen_at = now() - interval '10 days'
      where client in (${OTHER}::uuid, '4b6f6a2e-3c1d-4f7a-9b8e-2d4c6e8f0a1b'::uuid)`;
    expect((await owner()).summary).toEqual({ visits: 3, players: 3, median: 20, finished: [3, 3, 3, 2, 2, 1, 1, 1, 1] });
  });

  test('a player from before play history was asked is marked as never asked', async () => {
    await sql`drop table events, visits`;
    await sql`alter table players drop column track, drop column track_at`;
    const [{ id }] = await sql`insert into players (email) values ('old@b.co') returning id`;
    await store.migrate();
    jar = `pixembly=${seal('test-secret', 'player', `${id}~${Buffer.from('old@b.co').toString('base64url')}`, 9e15)}`;
    expect(await (await call('/api/session')).json()).toEqual({ email: 'old@b.co', track: null });
    expect((await track()).status).toBe(403);
    expect((await owner()).players[0]).toMatchObject({ email: 'old@b.co', track: null, visits: 0 });
  });

  test('visits are deleted after 180 days', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track();
    await track({ visit: OTHER });
    await sql`update visits set started_at = now() - interval '181 days' where client = ${VISIT}::uuid`;
    expect(await store.cleanup()).toBe(1);
    expect(await count()).toEqual({ visits: 1, events: 1 });
  });

  test('forgetting a player deletes the history too', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    await track();
    await call('/inbox/login', { password: 'open sesame' });
    expect((await call('/inbox/forget', { id: 1 })).status).toBe(204);
    expect(await count()).toEqual({ visits: 0, events: 0 });
  });

  test('a flood is stopped', async () => {
    await call('/api/join', { email: 'a@b.co', news: false, track: true });
    for (let i = 0; i < 1000; i++) await track({ events: [] });
    expect((await track({ events: [] })).status).toBe(429);
  });
});

test('nothing outside the site is served', async () => {
  for (const p of ['/inbox.html', '/server.ts', '/assets/../inbox.js', '/nope', '/assets/nope.js']) expect((await call(p)).status).toBe(404);
});
