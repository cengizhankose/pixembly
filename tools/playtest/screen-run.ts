/**
 * The bot in front of the real screen: every build, patent and menu goes through mouse and keyboard
 * events in Chrome. Runs on logan only. Reads the game through `window.__pixembly` (needs `?test`).
 *
 *   bun screen-run.ts <url> <folder for pictures> [last charter to play, default 9]
 */
import { mkdirSync } from 'node:fs';
import { Kind, type Dir } from '../../web/src/core/ids';
import { Bot, Stuck, type Hands } from './bot';
import { Tab } from './cdp';

const [url = 'http://127.0.0.1:5181/?test', out = '/tmp/pixembly-shots', lastArg = '9'] = process.argv.slice(2);
const last = Number(lastArg);
mkdirSync(out, { recursive: true });

const SLOT_OF = new Map<Kind, number>([
  [Kind.belt, 1], [Kind.splitter, 1], [Kind.tunnel, 1], [Kind.sorter, 1], [Kind.express, 1],
  [Kind.extractor, 2], [Kind.furnace, 3], [Kind.press, 4], [Kind.lathe, 4], [Kind.loom, 5],
  [Kind.assembler, 6], [Kind.vat, 6], [Kind.depot, 7], [Kind.rail, 7], [Kind.drive, 8], [Kind.hall, 8],
]);

const tab = await Tab.open(url);
const S = 'window.__pixembly.session';
const G = 'window.__pixembly.store.getState()';
const core = <T>(call: string) => tab.eval<T>(`${S}.core().${call}`);
let shots = 0;
const shot = async (name: string) => tab.shot(`${out}/${String(++shots).padStart(3, '0')}-${name}.png`);

class Finished extends Error {}

/** Moves the map when a panel covers the tile, as a player would, and returns where to click. */
async function show(x: number, y: number): Promise<{ x: number; y: number }> {
  return tab.eval(`(() => {
    const cam = ${S}.renderer.camera;
    const p = cam.tileToScreen(${x} + 0.5, ${y} + 0.5);
    const clear = p.x > 60 && p.x < innerWidth - 60 && document.elementFromPoint(p.x, p.y)?.tagName === 'CANVAS';
    if (!clear) { cam.x = ${x} + 0.5; cam.y = ${y} + 0.5; cam.clamp(); }
    return cam.tileToScreen(${x} + 0.5, ${y} + 0.5);
  })()`);
}

async function hold(kind: Kind, dir: Dir): Promise<void> {
  const slot = SLOT_OF.get(kind)!;
  for (let i = 0; i < 12 && (await tab.eval<number>(`${G}.tool`)) !== kind; i++) await tab.key(String(slot));
  if ((await tab.eval<number>(`${G}.tool`)) !== kind) throw new Stuck(`Key ${slot} never selects kind ${kind}`);
  for (let i = 0; i < 4 && (await tab.eval<number>(`${G}.dir`)) !== dir; i++) await tab.key('r');
}

/** Opens a panel with its key, clicks one button in it, closes it again. */
async function inPanel(key: string, panel: string, selector: string): Promise<boolean> {
  if ((await tab.eval<string | null>(`${G}.tool`)) !== null) await tab.key('Escape');
  if ((await tab.eval<string | null>(`${G}.panel`)) !== panel) await tab.key(key);
  await tab.until(`${G}.panel === ${JSON.stringify(panel)}`, 3000);
  await Bun.sleep(150);
  const there = await tab.eval<boolean>(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e?.scrollIntoView({ block: 'center' }); return !!e && !e.disabled; })()`);
  if (there) await tab.clickOn(selector);
  await Bun.sleep(80);
  await tab.key('Escape');
  return there;
}

const placed: Record<string, number> = {};
const hands: Hands = {
  async place(kind, x, y, dir) {
    placed[kind] = (placed[kind] ?? 0) + 1;
    for (let attempt = 0; attempt < 3; attempt++) {
      await hold(kind, dir);
      // The hall is centred on the cursor; its position is the top-left tile.
      const p = kind === Kind.hall ? await show(x + 1, y + 1) : await show(x, y);
      const under = await tab.eval<string>(`(() => { const e = document.elementFromPoint(${p.x}, ${p.y}); return e ? e.tagName + '.' + e.className : 'none'; })()`);
      await tab.click(p.x, p.y);
      const b = await core<{ kind: number; dir: number } | null>(`buildingAt(${x}, ${y})`);
      if (b?.kind === kind) return 0;
      const code = await core<number>(`check(${kind}, ${x}, ${y}, ${dir})`);
      console.log(`missed click: kind ${kind} at ${x},${y}, screen ${Math.round(p.x)},${Math.round(p.y)} over ${under}, check ${code}`);
      console.log(await tab.eval<string>(`JSON.stringify({ events: window.pixEvents.slice(-14), state: (({ tool, dir, panel, hover, notes, paused, victory }) => ({ tool, dir, panel, hover, notes, paused, victory }))(${G}) })`));
      await shot(`missed-${kind}`);
      if (code < 0) return code;
      await Bun.sleep(400);
    }
    return -7;
  },
  async remove(x, y) {
    const p = await show(x, y);
    await tab.click(p.x, p.y, 'right');
    return (await core(`buildingAt(${x}, ${y})`)) === null ? 0 : -6;
  },
  async patent(item) {
    const ok = await inPanel('p', 'patents', `[data-patent="${item}"]`);
    return ok ? 0 : -7;
  },
  async accept(slot) {
    const ok = await inPanel('c', 'contracts', `[data-accept="${slot}"]`);
    return ok ? 0 : -7;
  },
  async judge() {
    if ((await tab.eval<string | null>(`${G}.panel`)) !== 'exhibition') await tab.key('e');
    await tab.until(`${G}.panel === 'exhibition' && document.querySelector('[data-judge]:not([disabled])')`, 5000);
    await shot('before-the-jury');
    await tab.clickOn('[data-judge]');
    await Bun.sleep(2500);
    await shot('verdict');
    return 0;
  },
  async wait(ticks) {
    const from = await tab.eval<number>(`${G}.hud.tick`);
    await tab.until(`${G}.hud.tick >= ${from + ticks} || ${G}.victory`, 30_000 + ticks * 60);
  },
  async map() {
    return Uint32Array.from(await core<number[]>('map().reduce((a, v) => (a.push(v), a), [])'));
  },
  hud: () => core('hud()'),
  async charter() {
    const c = await core<{ n: number; title: string; text: string; goals: never[]; unlocks: never[] }>('query(23)');
    if (c.n > last) throw new Finished();
    return c;
  },
  item: (i) => core(`query(20, ${i})`),
  inventions: () => core('query(22)'),
  kinds: () => core('query(2)'),
  contracts: () => core('query(24)'),
  exhibition: () => core('query(26)'),
  building: (x, y) => core(`buildingAt(${x}, ${y})`),
  async log(line) {
    console.log(line);
    await shot(line.slice(0, 24).replace(/[^a-z0-9]+/gi, '-').toLowerCase());
  },
};

await tab.until(`${G}.core === 'ready'`);
await Bun.sleep(4000);
await shot('title');
await tab.clickOn('[data-new-factory]');
await Bun.sleep(300);
if ((await tab.eval<string | null>(`${G}.panel`)) === 'confirmNew') await tab.clickOn('[data-confirm-new]');
await tab.until(`${G}.screen === 'game' && ${G}.hud`);
await Bun.sleep(1500);
await shot('first-minute');
await tab.eval(`(() => {
  window.pixEvents = [];
  for (const n of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'pointermove', 'keydown', 'blur', 'focus'])
    addEventListener(n, (e) => { window.pixEvents.push([Math.round(performance.now()), n, e.key ?? e.button ?? '', e.target?.tagName ?? 'window', Math.round(e.clientX ?? 0), Math.round(e.clientY ?? 0)].join(' ')); if (window.pixEvents.length > 60) window.pixEvents.shift(); }, true);
})()`);
await tab.key('.');
await tab.key('.');
console.log('speed', await tab.eval(`${G}.speed`), 'gpu fps', await tab.fps(3));

let failed = false;
try {
  await new Bot(hands).play();
} catch (e) {
  if (!(e instanceof Finished)) {
    failed = true;
    console.log(`FAILED: ${(e as Error).message}`);
  }
}
await Bun.sleep(1500);
await shot('end');
console.log('placed', JSON.stringify(placed), 'end fps', await tab.fps(5), 'hud', JSON.stringify(await core('hud()')));
console.log(`problems: ${tab.problems.length}`, tab.problems.slice(0, 10));
await tab.close();
process.exit(failed || tab.problems.length ? 1 : 0);
