/**
 * Opens a late-game factory on the real screen and walks through everything the bot does not touch:
 * every panel, belt dragging, undo, removal, saving, reloading, phone size.
 *   bun tour.ts <url> <picture folder>     (expects late.pixembly next to this file)
 */
import { mkdirSync } from 'node:fs';
import { Tab } from './cdp';

const [url = 'http://127.0.0.1:5181/?test', out = '/tmp/pixembly-tour'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const S = 'window.__pixembly.session';
const G = 'window.__pixembly.store.getState()';
let n = 0;
let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

async function boot(w: number, h: number, mobile: boolean): Promise<Tab> {
  const t = await Tab.open(url, w, h, mobile);
  await t.until(`${G}.core === 'ready'`);
  await t.eval(`(async () => {
    const bytes = await (await fetch('late.pixembly')).arrayBuffer();
    const err = await ${S}.importSave(new File([bytes], 'late.pixembly'));
    if (err) throw new Error(err);
  })()`);
  await t.until(`${G}.screen === 'game' && ${G}.hud`);
  await t.until(`!${G}.panel || true`);
  await Bun.sleep(1200);
  return t;
}

const t = await boot(1440, 900, false);
const shot = (name: string) => t.shot(`${out}/${String(++n).padStart(2, '0')}-${name}.png`);
const overflow = () =>
  t.eval<string[]>(`[...document.querySelectorAll('.panel, .drawer, [role=dialog], button')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1) && !(function scrolls(p) { return !!p && (/auto|scroll/.test(getComputedStyle(p).overflowY + getComputedStyle(p).overflowX) || scrolls(p.parentElement)); })(e.parentElement);
  }).map((e) => e.className + ' ' + (e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 30)).slice(0, 6)`);

await shot('factory');
check('frame rate of a late factory', (await t.fps(3)).fps > 55, JSON.stringify(await t.fps(3)));
for (const f of [0.6, 0.45]) {
  await t.eval(`${S}.renderer.camera.zoomAt(720, 450, ${f})`);
  await Bun.sleep(300);
  await shot(`zoomed-out-${f}`);
}
check('frame rate zoomed out', (await t.fps(3)).fps > 55, JSON.stringify(await t.fps(3)));
await t.eval(`${S}.renderer.camera.zoomAt(720, 450, 3.7)`);

for (const [key, panel] of [['p', 'patents'], ['n', 'notebook'], ['c', 'contracts'], ['e', 'exhibition']] as const) {
  await t.key(key);
  await Bun.sleep(400);
  check(`${key} opens ${panel}`, (await t.eval(`${G}.panel`)) === panel);
  await shot(panel);
  const bad = await overflow();
  check(`${panel} fits the screen`, bad.length === 0, bad.join(' | '));
  await t.key('Escape');
  await Bun.sleep(150);
  check(`Esc closes ${panel}`, (await t.eval(`${G}.panel`)) === null);
}
for (const panel of ['warehouse', 'telegrams', 'settings', 'help', 'menu', 'online']) {
  await t.eval(`${S}.openPanel('${panel}')`);
  await Bun.sleep(400);
  await shot(panel);
  const bad = await overflow();
  check(`${panel} fits the screen`, bad.length === 0, bad.join(' | '));
  await t.key('Escape');
  await Bun.sleep(150);
}

// Belts by dragging, on free ground.
const spot = await t.eval<{ x: number; y: number }>(`(() => {
  const c = ${S}.core();
  for (let y = 20; y < 230; y++) for (let x = 20; x < 230; x++) {
    let free = true;
    for (let v = 0; v < 6 && free; v++) for (let u = 0; u < 8 && free; u++) free = c.check(1, x + u, y + v, 1) === 0;
    if (free) return { x, y };
  }
})()`);
await t.eval(`(() => { const c = ${S}.renderer.camera; c.zoom = 48; c.x = ${spot.x} + 4; c.y = ${spot.y} + 3; c.clamp(); })()`);
await Bun.sleep(200);
const at = (x: number, y: number) => t.eval<{ x: number; y: number }>(`${S}.renderer.camera.tileToScreen(${spot.x + x} + 0.5, ${spot.y + y} + 0.5)`);
const before = await t.eval<number>(`${S}.core().hud().buildings`);
await t.key('Escape');
await t.until(`${G}.panel === null || ${G}.panel === 'menu'`);
if ((await t.eval(`${G}.panel`)) === 'menu') await t.key('Escape');
for (let i = 0; i < 8 && (await t.eval(`${G}.tool`)) !== 1; i++) await t.key('1');
const [a, b, c] = [await at(1, 1), await at(6, 1), await at(6, 4)];
await t.drag([[a.x, a.y], [b.x, b.y], [c.x, c.y]]);
await Bun.sleep(200);
await shot('dragged-belt');
const dirs = await t.eval<string>(`(() => { const c = ${S}.core(); const o = []; for (const [x, y] of [[1,1],[5,1],[6,1],[6,3],[6,4]]) { const b = c.buildingAt(${spot.x} + x, ${spot.y} + y); o.push(b ? 'NESW'[b.dir] : '-'); } return o.join(''); })()`);
check('a dragged belt turns by itself', dirs === 'EESSS', dirs);
const after = await t.eval<number>(`${S}.core().hud().buildings`);
check('the drag laid 9 belts', after - before === 9, String(after - before));
await t.key('z', 'KeyZ', 4);
await Bun.sleep(150);
check('Cmd+Z takes the whole drag back', (await t.eval(`${S}.core().hud().buildings`)) === before);
await t.key('Escape');

// Pause, speed, save, reload.
await t.key(' ', 'Space');
const t0 = await t.eval<number>(`${S}.core().hud().tick`);
await Bun.sleep(500);
check('Space pauses', (await t.eval(`${S}.core().hud().tick`)) === t0);
await t.key(' ', 'Space');
await t.eval(`${S}.saveNow()`);
await t.until(`${G}.lastSave`);
const money = await t.eval<number>(`Math.round(${S}.core().hud().patents)`);
await t.go(url);
await t.until(`${G}.core === 'ready' && ${G}.hasSave`);
await Bun.sleep(5000);
await shot('title-with-save');
await t.eval(`[...document.querySelectorAll('button')].find((b) => /continue/i.test(b.textContent)).setAttribute('data-tour-continue', '')`);
await t.clickOn('[data-tour-continue]');
await t.until(`${G}.screen === 'game' && ${G}.hud`);
check('the factory is back after a reload', (await t.eval(`Math.round(${S}.core().hud().patents)`)) === money);
// The registry is optional and not running here.
const problems = t.problems.filter((p) => !p.includes('/health'));
check('no page errors on desktop', problems.length === 0, problems.join(' | '));
await t.close();

for (const [w, h, name, mobile] of [[1024, 640, 'small', false], [390, 844, 'phone', true]] as const) {
  const p = await boot(w, h, mobile);
  await p.shot(`${out}/${name}-factory.png`);
  await p.eval(`${S}.chooseKind(1)`);
  await Bun.sleep(300);
  await p.shot(`${out}/${name}-tool.png`);
  await p.eval(`${S}.setTool(null)`);
  for (const panel of ['patents', 'notebook', 'menu']) {
    await p.eval(`${S}.openPanel('${panel}')`);
    await Bun.sleep(400);
    await p.shot(`${out}/${name}-${panel}.png`);
    await p.eval(`${S}.openPanel(null)`);
  }
  const wide = await p.eval<number>('document.documentElement.scrollWidth - innerWidth');
  check(`${name}: nothing scrolls sideways`, wide <= 0, String(wide));
  check(`${name}: no page errors`, p.problems.length === 0, p.problems.join(' | '));
  await p.close();
}
console.log(failures ? `${failures} FAILED` : 'all good');
process.exit(failures ? 1 : 0);
