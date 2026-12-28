import { afterEach, describe, expect, test } from 'bun:test';
import { compileCore, LoadError, type Hud } from '../src/core/core';
import { checkAccount, feedbackContext, getSession, join, leave, sendFeedback, SITE, SiteError } from '../src/site/client';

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
    const e = await refusal(join('a@b.co', false));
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

  test('join posts JSON and returns the kept address', async () => {
    stub(() => json(200, { email: 'ada@example.com' }));
    expect(await join(' Ada@Example.com ', true)).toBe('ada@example.com');
    expect(calls[0]!.url).toBe('/api/join');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ email: ' Ada@Example.com ', news: true });
  });

  test('session: an address or null; a garbled answer is an error', async () => {
    stub(() => json(200, { email: null }));
    expect(await getSession()).toBeNull();
    stub(() => json(200, { email: 'ada@example.com' }));
    expect(await getSession()).toBe('ada@example.com');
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
    expect(await checkAccount()).toEqual({ account: 'off', email: null });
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
