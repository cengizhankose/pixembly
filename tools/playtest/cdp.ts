/**
 * Drives one tab of an already running Chrome over the DevTools protocol, with real input events.
 * Start Chrome with --remote-debugging-port=9335 and a separate profile, or set CDP to another endpoint.
 * Never point it at a browser someone is using.
 */
const ENDPOINT = process.env.CDP ?? 'http://127.0.0.1:9335';

type Params = Record<string, unknown>;
interface Reply {
  id?: number;
  method?: string;
  params?: Params;
  result?: Params;
  error?: { message: string };
}

async function plainPage(): Promise<string> {
  const res = await fetch(`${ENDPOINT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
  return ((await res.json()) as { id: string }).id;
}

/** The browser connection has to stay open: closing it disposes the storage of its pages. */
let browser: Promise<(method: string, params?: Params) => Promise<Params>> | undefined;
function browserCall(): NonNullable<typeof browser> {
  browser ??= (async () => {
    const { webSocketDebuggerUrl } = (await (await fetch(`${ENDPOINT}/json/version`)).json()) as { webSocketDebuggerUrl: string };
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise<void>((ok) => (ws.onopen = () => ok()));
    const waiting = new Map<number, (r: Reply) => void>();
    ws.onmessage = (m) => {
      const r = JSON.parse(String(m.data)) as Reply;
      if (r.id !== undefined) waiting.get(r.id)?.(r);
    };
    let next = 1;
    return (method: string, params: Params = {}) =>
      new Promise<Params>((ok, no) => {
        const id = next++;
        waiting.set(id, (r) => (r.error ? no(new Error(r.error.message)) : ok(r.result ?? {})));
        ws.send(JSON.stringify({ id, method, params }));
      });
  })();
  return browser;
}

async function isolatedPage(): Promise<string> {
  const call = await browserCall();
  const { browserContextId } = await call('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId });
  return targetId as string;
}

export class Tab {
  private next = 1;
  private readonly waiting = new Map<number, { ok(r: Params): void; no(e: Error): void }>();
  /** Page errors and console errors, in order. */
  readonly problems: string[] = [];

  private constructor(
    private readonly ws: WebSocket,
    readonly id: string,
    private readonly metrics: Params,
  ) {
    ws.onmessage = (m) => this.receive(JSON.parse(String(m.data)) as Reply);
  }

  /** `isolated` gives the tab its own storage, like a second player on another computer. */
  static async open(url: string, width = 1440, height = 900, mobile = false, isolated = false): Promise<Tab> {
    const id = isolated ? await isolatedPage() : await plainPage();
    const ws = new WebSocket(`${ENDPOINT.replace('http', 'ws')}/devtools/page/${id}`);
    await new Promise<void>((ok, no) => {
      ws.onopen = () => ok();
      ws.onerror = () => no(new Error('DevTools socket failed'));
    });
    const tab = new Tab(ws, id, { width, height, deviceScaleFactor: 1, mobile });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map((m) => tab.send(m)));
    await tab.send('Emulation.setDeviceMetricsOverride', tab.metrics);
    if (mobile) {
      await tab.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const features = [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }];
      await tab.send('Emulation.setEmulatedMedia', { features });
    }
    // Keeps requestAnimationFrame running while the display is locked or the window is covered.
    await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await tab.send('Page.bringToFront');
    await tab.go(url);
    return tab;
  }

  private receive(r: Reply): void {
    if (r.id !== undefined) {
      const w = this.waiting.get(r.id);
      this.waiting.delete(r.id);
      if (r.error) w?.no(new Error(r.error.message));
      else w?.ok(r.result ?? {});
      return;
    }
    const p = r.params as Record<string, any> | undefined;
    if (r.method === 'Runtime.exceptionThrown') {
      this.problems.push(`exception: ${p?.exceptionDetails?.exception?.description ?? p?.exceptionDetails?.text}`);
    }
    if (r.method === 'Runtime.consoleAPICalled' && p?.type === 'error') {
      this.problems.push(`console: ${p.args.map((a: any) => a.value ?? a.description).join(' ')}`);
    }
    if (r.method === 'Log.entryAdded' && p?.entry?.level === 'error') {
      this.problems.push(`log: ${p.entry.text} ${p.entry.url ?? ''}`);
    }
  }

  send(method: string, params: Params = {}): Promise<Params> {
    const id = this.next++;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async go(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
    await this.until('document.readyState === "complete"');
  }

  async eval<T>(code: string): Promise<T> {
    const r = (await this.send('Runtime.evaluate', {
      expression: code,
      awaitPromise: true,
      returnByValue: true,
    })) as { result: { value: T }; exceptionDetails?: { exception?: { description?: string }; text: string } };
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  async until(code: string, ms = 15_000): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await this.eval<boolean>(`Boolean(${code})`).catch(() => false)) return;
      await Bun.sleep(50);
    }
    throw new Error(`Timed out: ${code}`);
  }

  async mouse(type: 'mousePressed' | 'mouseReleased' | 'mouseMoved', x: number, y: number, button = 'none', buttons = 0): Promise<void> {
    await this.send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
  }

  async click(x: number, y: number, button: 'left' | 'right' = 'left'): Promise<void> {
    await this.mouse('mouseMoved', x, y);
    await this.mouse('mousePressed', x, y, button, button === 'left' ? 1 : 2);
    await this.mouse('mouseReleased', x, y, button);
  }

  async drag(points: readonly (readonly [number, number])[], button: 'left' | 'right' = 'left'): Promise<void> {
    const mask = button === 'left' ? 1 : 2;
    const [first, ...rest] = points;
    if (!first) return;
    await this.mouse('mouseMoved', first[0], first[1]);
    await this.mouse('mousePressed', first[0], first[1], button, mask);
    let [px, py] = first;
    for (const [x, y] of rest) {
      const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 16));
      for (let i = 1; i <= n; i++) {
        await this.mouse('mouseMoved', px + ((x - px) * i) / n, py + ((y - py) * i) / n, button, mask);
      }
      [px, py] = [x, y];
    }
    await this.mouse('mouseReleased', px, py, button);
  }

  async wheel(x: number, y: number, deltaY: number): Promise<void> {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
  }

  async key(key: string, code = key.length === 1 ? (/\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`) : key, modifiers = 0): Promise<void> {
    const vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Escape: 27, Enter: 13, Tab: 9 } as Record<string, number>)[key] ?? 0;
    const text = key.length === 1 && modifiers === 0 ? { text: key } : {};
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode: vk, ...text });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: vk });
  }

  /** Clicks the centre of the first visible element that matches. */
  async clickOn(selector: string): Promise<void> {
    const box = await this.eval<{ x: number; y: number } | null>(`(() => {
      for (const e of document.querySelectorAll(${JSON.stringify(selector)})) {
        const r = e.getBoundingClientRect();
        if (r.width && r.height) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      return null;
    })()`);
    if (!box) throw new Error(`Not on screen: ${selector}`);
    await this.click(box.x, box.y);
  }

  /**
   * Never run this next to input: while Chrome captures on a retina display it scales mouse positions
   * by two, and keeps doing so until the metrics are set again.
   */
  async shot(path: string): Promise<void> {
    const r = (await this.send('Page.captureScreenshot', { format: 'png' })) as { data: string };
    await this.send('Emulation.setDeviceMetricsOverride', this.metrics);
    await Bun.write(path, Buffer.from(r.data, 'base64'));
  }

  /** Frames per second and the slowest frame over `seconds`. */
  fps(seconds = 3): Promise<{ fps: number; worst: number }> {
    return this.eval(`new Promise((done) => {
      let n = 0, worst = 0, start = 0, last = 0;
      const f = (t) => {
        if (!start) start = t; else { n++; worst = Math.max(worst, t - last); }
        last = t;
        if (t - start < ${seconds * 1000}) requestAnimationFrame(f);
        else done({ fps: Math.round((n * 10000) / (t - start)) / 10, worst: Math.round(worst) });
      };
      requestAnimationFrame(f);
    })`);
  }

  async close(): Promise<void> {
    this.ws.close();
    await fetch(`${ENDPOINT}/json/close/${this.id}`);
  }
}
