/**
 * The heart of the game on the real screen: feed raw materials to machines nobody would think of,
 * watch the invention card, file the patent from it, keep and find the item in the Notebook.
 */
import { mkdirSync } from 'node:fs';
import { Kind } from '../../web/src/core/ids';
import { Tab } from './cdp';

const [url = 'http://127.0.0.1:5181/?test', out = '/tmp/pixembly-invent'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const S = 'window.__pixembly.session';
const G = 'window.__pixembly.store.getState()';
let failures = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` ${JSON.stringify(detail)}`}`);
};
const t = await Tab.open(url);
await t.until(`${G}.core === 'ready'`);
await t.eval(`(async () => { const b = await (await fetch('late.pixembly')).arrayBuffer(); const e = await ${S}.importSave(new File([b], 'late.pixembly')); if (e) throw new Error(e); })()`);
await t.until(`${G}.screen === 'game' && ${G}.hud`);
const known = await t.eval<number>(`${S}.core().query(22).length`);

/** A free run of four tiles east of a deposit of this raw item. */
const site = (raw: number) => t.eval<{ x: number; y: number } | null>(`(() => {
  const c = ${S}.core(), m = c.map();
  for (let y = 3; y < 250; y++) for (let x = 3; x < 248; x++) {
    if ((m[y * 256 + x] & 255) !== ${raw + 1}) continue;
    if (c.check(6, x, y, 1) === 0 && [1, 2, 3].every((k) => c.check(1, x + k, y, 1) === 0)) return { x, y };
  }
  return null;
})()`);
const built: string[] = [];
for (const [raw, first, second] of [[7, Kind.lathe, Kind.loom], [1, Kind.press, Kind.press], [3, Kind.lathe, Kind.lathe]] as const) {
  const p = await site(raw);
  if (!p) continue;
  const ok = await t.eval<boolean>(`(() => { const c = ${S}.core(); return [[6, 0], [${first}, 1], [${second}, 2], [13, 3]].every(([k, d]) => c.command(1, k, ${p.x} + d, ${p.y}, 1) > 0); })()`);
  built.push(`${raw}:${first}+${second}:${ok}`);
  if (built.length === 1) await t.eval(`(() => { const cam = ${S}.renderer.camera; cam.x = ${p.x} + 2; cam.y = ${p.y} + 1; cam.clamp(); })()`);
}
await t.until(`${S}.core().query(22).length > ${known}`, 20_000);
await Bun.sleep(700);
await t.shot(`${out}/1-card.png`);
await t.until(`${S}.core().query(22).some((i) => !${S}.core().query(20, i).curated)`, 20_000);
await Bun.sleep(4000);
await t.shot(`${out}/2-stack.png`);
const made = await t.eval<{ i: number; name: string; curated: boolean; owner: number; price: number }[]>(`${S}.core().query(22).slice(0, ${S}.core().query(22).length - ${known}).map((i) => ${S}.core().query(20, i))`);
check('machines invent things', made.length >= 2, made.map((m) => `${m.name}${m.curated ? '' : ' (invented)'}`));
check('some are the engine\'s own', made.some((m) => !m.curated));

const patents = await t.eval<number>(`${S}.core().hud().patents`);
const label = await t.eval<string | null>(`(() => { const b = [...document.querySelectorAll('button')].find((b) => /^file patent/i.test(b.innerText.trim()) && !b.disabled && b.getBoundingClientRect().width); b?.setAttribute('data-file', ''); return b?.innerText ?? null; })()`);
check('the card offers the patent', label !== null, label);
if (label) {
  await t.clickOn('[data-file]');
  await Bun.sleep(350);
  await t.shot(`${out}/3-stamped.png`);
  check('one click files it', (await t.eval<number>(`${S}.core().hud().patents`)) === patents + 1);
}
const mine = await t.eval<{ i: number; name: string }>(`${S}.core().query(20, ${S}.core().query(22)[0])`);
await t.key('n');
await Bun.sleep(400);
await t.key('/', 'Slash');
await t.send('Input.insertText', { text: mine.name });
await Bun.sleep(400);
const row = await t.eval<boolean>(`(() => { const e = [...document.querySelectorAll('[class*=nb-item]')].find((e) => e.innerText.includes(${JSON.stringify(mine.name)})); e?.setAttribute('data-row', ''); return !!e; })()`);
check('the Notebook finds it', row, mine.name);
if (row) await t.clickOn('[data-row]');
await Bun.sleep(300);
await t.shot(`${out}/4-notebook.png`);
check('no page errors', t.problems.length === 0, t.problems);
await t.close();
console.log(failures ? `${failures} FAILED` : 'all good', built.join(' '));
process.exit(failures ? 1 : 0);
