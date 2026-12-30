import { afterEach, describe, expect, test } from 'bun:test';
import { compileCore, LoadError, type Hud } from '../src/core/core';
import { checkAccount, feedbackContext, getSession, join, leave, sendFeedback, setConsent, SITE, SiteError, type FeedbackContext, type TrackBody } from '../src/site/client';
import { IDLE_MS, MAX_WAITING, NEW_VISIT_MS, RHYTHM_MS, Tracker, tracker } from '../src/site/track';

const realFetch = globalThis.fetch;
let calls: { url: string; init: RequestInit | undefined }[] = [];

function stub(answer: (url: string) => Response | Promise<Response>): void {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return answer(url);
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function refusal(p: Promise<unknown>): Promise<SiteError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(SiteError);
    return e as SiteError;
  }
  throw new Error('expected a refusal');
}

const json = (status: number, body: unknown) => Response.json(body, { status });

describe('site client errors', () => {
  test('no connection reads as offline, status 0', async () => {
    stub(() => {
      throw new TypeError('Failed to fetch');
    });
    const e = await refusal(getSession());
    expect(e.status).toBe(0);
    expect(e.message).toContain('No connection');
  });

  test('a timeout says the office did not answer', async () => {
    stub(() => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    const e = await refusal(join('a@b.co', false, false));
    expect(e.status).toBe(0);
    expect(e.message).toContain('did not answer in time');
  });

  test("the server's own words win for 400, 401, 429 and 503", async () => {
    for (const [status, text] of [
      [400, 'That does not look like an email address. Check it once more.'],
      [401, 'Enter your email first.'],
      [429, 'Too many tries from here. Wait an hour and try again.'],
      [503, 'The office is closed for a moment. Try again shortly.'],
    ] as const) {
      stub(() => json(status, { error: text }));
      const e = await refusal(sendFeedback('bug', 'x', feedbackContext({ screen: 'title', hud: null, visiting: null }, { width: 1, height: 1, touch: false })));
      expect(e.status).toBe(status);
      expect(e.message).toBe(text);
    }
  });

  test('a page from a proxy in between gets a readable fallback', async () => {
    for (const status of [400, 401, 429, 503]) {
      stub(() => new Response('<html>Bad gateway</html>', { status, headers: { 'content-type': 'text/html' } }));
      const e = await refusal(leave());
      expect(e.status).toBe(status);
      expect(e.message).not.toContain('<html>');
      expect(e.message.length).toBeGreaterThan(10);
    }
    stub(() => new Response('', { status: 500 }));
    expect((await refusal(leave())).message).toContain('500');
  });

  test('join posts the address and both choices, and returns what was kept', async () => {
    stub(() => json(200, { email: 'ada@example.com', track: true }));
    expect(await join(' Ada@Example.com ', false, true)).toEqual({ email: 'ada@example.com', track: true });
    expect(calls[0]!.url).toBe('/api/join');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ email: ' Ada@Example.com ', news: false, track: true });
  });

  test('consent posts the new choice', async () => {
    stub(() => new Response(null, { status: 204 }));
    await setConsent(false);
    expect(calls[0]!.url).toBe('/api/consent');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ track: false });
  });

  test('session: an address or null, and the choice or null; a garbled answer is an error', async () => {
    stub(() => json(200, { email: null, track: null }));
    expect(await getSession()).toEqual({ email: null, track: null });
    stub(() => json(200, { email: 'ada@example.com', track: false }));
    expect(await getSession()).toEqual({ email: 'ada@example.com', track: false });
    stub(() => json(200, { email: 'ada@example.com', track: 'yes' }));
    expect(await getSession()).toEqual({ email: 'ada@example.com', track: null });
    stub(() => new Response('not json', { status: 200 }));
    expect((await refusal(getSession())).message).toContain('garbled');
  });
});

describe('feedback context', () => {
  const hud: Hud = {
    money: 500,
    tick: 20 * 60 * 42 + 500,
    inventions: 17,
    patents: 9,
    charter: 3,
    charterProgress: 0.4,
    incomePerMinute: 120,
    royaltiesPerMinute: 0,
    stock: 40,
    unlocked: 12,
    patentable: 1,
    won: false,
    buildings: 230,
    moving: 80,
  };

  test('with a running game: charter, minutes, inventions, buildings', () => {
    expect(feedbackContext({ screen: 'game', hud, visiting: null }, { width: 390.4, height: 844, touch: true })).toEqual({
      screen: 'game',
      charter: 3,
      minutes: 42,
      inventions: 17,
      buildings: 230,
      viewport: '390x844',
      touch: true,
      build: 'dev',
    });
  });

  test('without a game: only the screen and the browser', () => {
    expect(feedbackContext({ screen: 'title', hud: null, visiting: null }, { width: 1024, height: 640, touch: false })).toEqual({
      screen: 'title',
      charter: null,
      minutes: null,
      inventions: null,
      buildings: null,
      viewport: '1024x640',
      touch: false,
      build: 'dev',
    });
  });

  test("a visited factory's numbers are not the player's", () => {
    const c = feedbackContext({ screen: 'game', hud, visiting: 'someone' }, { width: 800, height: 600, touch: false });
    expect([c.charter, c.minutes, c.inventions, c.buildings]).toEqual([null, null, null, null]);
  });
});

describe('without the site build', () => {
  test('nothing is requested before the engine', async () => {
    expect(SITE).toBe(false);
    stub(() => json(200, { email: 'x@y.zz' }));
    expect(await checkAccount()).toEqual({ account: 'off', email: null, track: null });
    expect(calls).toHaveLength(0);
  });
});

describe('engine load', () => {
  test('a refused load keeps its status and can be tried again', async () => {
    stub(() => new Response('', { status: 401 }));
    const first = await compileCore('pixembly.wasm').catch((e: unknown) => e);
    expect(first).toBeInstanceOf(LoadError);
    expect((first as LoadError).status).toBe(401);

    // The smallest valid module: magic and version.
    stub(() => new Response(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])));
    expect(await compileCore('pixembly.wasm')).toBeInstanceOf(WebAssembly.Module);
    expect(calls).toHaveLength(1);
  });
});

describe('play history', () => {
  const context: FeedbackContext = {
    screen: 'game',
    charter: 2,
    minutes: 5,
    inventions: 3,
    buildings: 40,
    viewport: '1440x900',
    touch: false,
    build: 'dev',
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  /** A tracker on a hand-turned clock; `answer` decides how the server replies. */
  function rig(site = true) {
    let now = 0;
    let visible = true;
    let visits = 0;
    const timers: { at: number; fn: () => void; live: boolean }[] = [];
    const sent: { body: TrackBody; keepalive: boolean }[] = [];
    const listeners = new Set<() => void>();
    const r: {
      input: () => void;
      listening: () => number;
      sent: typeof sent;
      answer: (body: TrackBody) => Promise<void>;
      t: Tracker;
      timers: () => number;
      advance: (ms: number) => Promise<void>;
      show: (on: boolean) => void;
      names: () => unknown[];
    } = {
      input: () => listeners.forEach((fn) => fn()),
      listening: () => listeners.size,
      sent,
      answer: (_body: TrackBody): Promise<void> => Promise.resolve(),
      t: new Tracker({
        site,
        now: () => now,
        visible: () => visible,
        uuid: () => `visit-${++visits}`,
        context: () => context,
        send: (body, keepalive): Promise<void> => {
          sent.push({ body, keepalive });
          return r.answer(body);
        },
        later: (fn, ms) => {
          const timer = { at: now + ms, fn, live: true };
          timers.push(timer);
          return () => {
            timer.live = false;
          };
        },
        listen: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      }),
      timers: () => timers.filter((x) => x.live).length,
      async advance(ms: number) {
        const end = now + ms;
        await settle();
        for (;;) {
          const next = timers.filter((x) => x.live && x.at <= end).sort((a, b) => a.at - b.at)[0];
          if (!next) break;
          now = next.at;
          next.live = false;
          next.fn();
          await settle();
        }
        now = end;
        await settle();
      },
      show(on: boolean) {
        visible = on;
        r.t.visibility(on);
      },
      names: () => sent.flatMap((s) => s.body.events.map((e) => e.value)),
    };
    return r;
  }
  const refuse = (status: number) => () => Promise.reject(new SiteError('no', status));

  test('without a yes nothing is recorded, sent or timed', async () => {
    const r = rig();
    r.t.record('factory', 'new');
    r.show(false);
    r.show(true);
    await r.advance(5 * RHYTHM_MS);
    expect(r.sent).toHaveLength(0);
    expect(r.timers()).toBe(0);
  });

  test('without the site build a yes changes nothing', async () => {
    const r = rig(false);
    r.t.start();
    r.t.record('factory', 'new');
    await r.advance(5 * RHYTHM_MS);
    expect(r.t.running).toBe(false);
    expect(r.sent).toHaveLength(0);
    expect(r.timers()).toBe(0);

    stub(() => new Response(null, { status: 204 }));
    tracker.start();
    tracker.record('factory', 'new');
    expect(tracker.running).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test('the first event goes at once, then every 30 seconds while visible, with visible seconds', async () => {
    const r = rig();
    r.t.start();
    await r.advance(10_000);
    expect(r.sent).toHaveLength(0);
    r.t.record('factory', 'new');
    expect(r.sent[0]).toEqual({ body: { visit: 'visit-1', since: 10_000, away: 0, context, seconds: 10, events: [{ n: 0, name: 'factory', value: 'new', ago: 0 }] }, keepalive: false });

    await r.advance(5_000);
    r.t.record('panel', 'patents');
    expect(r.sent).toHaveLength(1);
    await r.advance(RHYTHM_MS - 5_000);
    expect(r.sent[1]!.body).toMatchObject({ since: 40_000, seconds: 40, events: [{ n: 1, name: 'panel', value: 'patents', ago: 25_000 }] });
    await r.advance(RHYTHM_MS);
    expect(r.sent[2]!.body).toMatchObject({ visit: 'visit-1', seconds: 70, events: [] });
  });

  test('hiding flushes with keepalive and pauses the clock; 30 hidden minutes start a new visit', async () => {
    const r = rig();
    r.t.start();
    await r.advance(20_000);
    r.t.record('factory', 'continue');
    r.t.record('charter', 3);
    r.show(false);
    expect(r.sent[1]).toEqual({ body: { visit: 'visit-1', since: 20_000, away: 0, context, seconds: 20, events: [{ n: 1, name: 'charter', value: 3, ago: 0 }] }, keepalive: true });
    expect(r.timers()).toBe(0);

    await r.advance(10 * 60_000);
    expect(r.sent).toHaveLength(2);
    r.show(true);
    await r.advance(RHYTHM_MS);
    expect(r.sent[2]!.body).toMatchObject({ visit: 'visit-1', seconds: 50, events: [] });

    r.show(false);
    await r.advance(NEW_VISIT_MS);
    r.show(true);
    await r.advance(4_000);
    r.t.record('won');
    expect(r.sent.at(-1)!.body).toMatchObject({ visit: 'visit-2', since: 4_000, seconds: 4, events: [{ n: 0, name: 'won', value: null }] });
  });

  test('a failed send is tried again with the next one, each event once', async () => {
    const r = rig();
    r.t.start();
    r.answer = refuse(503);
    r.t.record('invention', 'Copper Wire');
    r.t.record('patent', 'Copper Wire');
    await r.advance(RHYTHM_MS);
    expect(r.t.running).toBe(true);
    expect(r.names()).toEqual(['Copper Wire', 'Copper Wire', 'Copper Wire']);

    // An unanswered request holds its events: the next one does not carry them again.
    let answer = () => {};
    r.answer = () => new Promise<void>((done) => (answer = done));
    await r.advance(RHYTHM_MS);
    r.answer = () => Promise.resolve();
    r.t.record('jury_lost');
    await r.advance(RHYTHM_MS);
    expect(r.sent.at(-1)!.body.events.map((e) => e.name)).toEqual(['jury_lost']);
    answer();
    await settle();
    await r.advance(RHYTHM_MS);
    expect(r.sent.at(-1)!.body.events).toEqual([]);
    // The retry carries the same numbers, so the server counts each once.
    expect(r.sent.at(-3)!.body.events.map((e) => [e.n, e.name])).toEqual([
      [0, 'invention'],
      [1, 'patent'],
    ]);
    expect(r.sent[0]!.body.events.map((e) => e.n)).toEqual([0]);
    expect(r.sent.at(-2)!.body.events.map((e) => e.n)).toEqual([2]);
  });

  test("a long-away visit's unsent events go under that visit, not the new one", async () => {
    const r = rig();
    r.t.start();
    r.t.record('factory', 'new');
    await r.advance(12_000);
    r.answer = refuse(0);
    r.t.record('panel', 'notebook');
    r.show(false);
    await r.advance(NEW_VISIT_MS);
    r.answer = () => Promise.resolve();
    r.show(true);
    await r.advance(RHYTHM_MS);
    expect(r.sent.at(-1)!.body).toMatchObject({ visit: 'visit-1', seconds: 12, events: [{ name: 'panel', value: 'notebook' }] });
    await r.advance(RHYTHM_MS);
    expect(r.sent.at(-1)!.body).toMatchObject({ visit: 'visit-2', seconds: 60, events: [] });
  });

  test('at most 200 events wait, the oldest go first', async () => {
    const r = rig();
    r.t.start();
    r.answer = refuse(503);
    r.t.record('factory', 'new');
    await settle();
    for (let i = 0; i < 250; i++) r.t.record('charter', i);
    r.answer = () => Promise.resolve();
    const before = r.sent.length;
    r.show(false);
    const flushed = r.sent.slice(before).flatMap((s) => s.body.events.map((e) => e.value));
    expect(flushed).toHaveLength(MAX_WAITING);
    expect(flushed[0]).toBe(50);
    expect(r.sent.slice(before).every((s) => s.keepalive && s.body.events.length <= 50)).toBe(true);
  });

  test('403 or 401 stops it for good', async () => {
    for (const status of [403, 401]) {
      const r = rig();
      r.t.start();
      r.answer = refuse(status);
      r.t.record('factory', 'new');
      await settle();
      expect(r.t.running).toBe(false);
      expect(r.timers()).toBe(0);
      r.t.record('won');
      r.show(false);
      r.show(true);
      await r.advance(5 * RHYTHM_MS);
      expect(r.sent).toHaveLength(1);
    }
  });

  test('five minutes without input: the clock stops at the last input plus five, one flush, then quiet', async () => {
    const r = rig();
    expect(r.listening()).toBe(0);
    r.t.start();
    expect(r.listening()).toBe(1);
    await r.advance(10_000);
    r.input();
    await r.advance(IDLE_MS + 60_000);
    const last = r.sent.at(-1)!;
    expect(last).toMatchObject({ keepalive: true, body: { visit: 'visit-1', seconds: 310 } });
    expect(r.timers()).toBe(0);
    const quiet = r.sent.length;
    await r.advance(10 * 60_000);
    expect(r.sent).toHaveLength(quiet);

    // Back within 30 minutes: the same visit goes on from where the clock stopped.
    r.input();
    await r.advance(RHYTHM_MS);
    expect(r.sent.at(-1)!.body).toMatchObject({ visit: 'visit-1', seconds: 340 });
    r.t.stop();
    expect(r.listening()).toBe(0);
  });

  test('a factory left alone is not play: its events wait, and go when the page closes', async () => {
    const r = rig();
    r.t.start();
    await r.advance(IDLE_MS + RHYTHM_MS);
    const quiet = r.sent.length;
    r.t.record('charter', 3);
    await r.advance(10 * RHYTHM_MS);
    expect(r.sent).toHaveLength(quiet);
    r.show(false);
    expect(r.sent.at(-1)).toMatchObject({ keepalive: true, body: { visit: 'visit-1', since: 630_000, away: 330_000, seconds: 300, events: [{ name: 'charter', value: 3 }] } });
  });

  test('over 30 minutes idle starts a new visit, numbered from 0', async () => {
    const r = rig();
    r.t.start();
    r.t.record('factory', 'continue');
    await r.advance(IDLE_MS + NEW_VISIT_MS + RHYTHM_MS);
    r.input();
    r.t.record('panel', 'warehouse');
    expect(r.sent.at(-1)!.body).toMatchObject({ visit: 'visit-2', since: 0, seconds: 0, events: [{ n: 0, name: 'panel', value: 'warehouse', ago: 0 }] });
  });

  test('finishing sends what waits, then stops', async () => {
    const r = rig();
    r.t.start();
    r.t.record('factory', 'new');
    r.t.record('panel', 'settings');
    await r.t.finish();
    expect(r.sent.at(-1)).toMatchObject({ keepalive: true, body: { events: [{ name: 'panel', value: 'settings' }] } });
    expect(r.t.running).toBe(false);
    expect(r.timers()).toBe(0);
  });
});
