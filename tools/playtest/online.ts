/**
 * Two players with separate storage meet in the registry: join, world patent, share, visit, like,
 * sell goods, a machine and a license, buy them, collect the money.
 */
import { mkdirSync } from 'node:fs';
import { Tab } from './cdp';

const [url = 'http://127.0.0.1:5181/?test', out = '/tmp/pixembly-online'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const root = new URL('../../', import.meta.url).pathname;
const server = Bun.spawn(['bun', 'src/main.ts'], {
  cwd: `${root}server`,
  env: { ...process.env, PIXEMBLY_PORT: '47815', PIXEMBLY_DB: `${out}/test.sqlite` },
  stdout: Bun.file(`${out}/server.log`),
  stderr: Bun.file(`${out}/server.err`),
});
const S = 'window.__pixembly.session';
const G = 'window.__pixembly.store.getState()';
let failures = 0;
let n = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${JSON.stringify(detail)})`}`);
};

class Player {
  constructor(readonly tab: Tab, readonly name: string) {}
  static async open(name: string, late: boolean): Promise<Player> {
    const t = await Tab.open(url, 1440, 900, false, true);
    await t.eval(`localStorage.setItem('pixembly.server', 'http://127.0.0.1:47815')`);
    await t.go(url);
    await t.until(`${G}.core === 'ready'`);
    if (late) {
      await t.eval(`(async () => { const b = await (await fetch('late.pixembly')).arrayBuffer(); const e = await ${S}.importSave(new File([b], 'late.pixembly')); if (e) throw new Error(e); })()`);
    } else await t.eval(`${S}.confirmNewFactory()`);
    await t.until(`${G}.screen === 'game' && ${G}.hud`);
    const p = new Player(t, name);
    await t.eval(`${S}.openPanel('online')`);
    await t.until(`document.querySelector('.ol-join input')`).catch(async (e: Error) => {
      console.log(await t.eval<string>(`document.querySelector('.ol')?.innerText ?? 'no online panel: ' + ${G}.panel`), t.problems);
      await t.shot(`${out}/no-join.png`);
      throw e;
    });
    await t.clickOn('.ol-join input');
    await t.send('Input.insertText', { text: name });
    await t.clickOn('.ol-join button[type=submit]');
    await t.until(`document.querySelector('.ol-tabs')`);
    return p;
  }
  text = (sel: string) => this.tab.eval<string>(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.innerText).join(' | ')`);
  money = () => this.tab.eval<number>(`${S}.core().hud().money`);
  async tabTo(t: string): Promise<void> {
    // Leaving and coming back loads the list again.
    await this.tab.clickOn(`#ol-tab-${t === 'patents' ? 'mail' : 'patents'}`);
    await Bun.sleep(300);
    await this.tab.clickOn(`#ol-tab-${t}`);
    await Bun.sleep(700);
  }
  async button(label: string, within = '.ol'): Promise<void> {
    await this.tab.until(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].some((b) => b.innerText.trim().startsWith(${JSON.stringify(label)}) && !b.disabled)`, 8000);
    await this.tab.eval(`(() => { document.querySelector('[data-hit]')?.removeAttribute('data-hit'); const b = [...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((b) => b.innerText.trim().startsWith(${JSON.stringify(label)}) && !b.disabled); b.scrollIntoView({ block: 'center' }); b.setAttribute('data-hit', ''); })()`);
    await this.tab.clickOn('[data-hit]');
    await Bun.sleep(700);
  }
  shot = (label: string) => this.tab.shot(`${out}/${String(++n).padStart(2, '0')}-${this.name.split(' ')[0]}-${label}.png`);
  async sell(kind: string, option: RegExp, price: number): Promise<void> {
    await this.tabTo('market');
    await this.button('Sell');
    await this.button(kind, '.ol-pick');
    await this.tab.until(`document.querySelector('.ol-sell select')`);
    await this.tab.eval(`(() => {
      const set = (e, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
      const s = document.querySelector('.ol-sell select');
      const o = [...s.options].find((o) => ${option}.test(o.textContent));
      if (!o) throw new Error('not on offer: ${option.source}: ' + [...s.options].map((o) => o.textContent).join(', '));
      set(s, o.value);
    })()`);
    await Bun.sleep(150);
    await this.tab.eval(`(() => { const e = [...document.querySelectorAll('.ol-sell input[type=number]')].at(-1); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${price}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await this.button('List for sale');
  }
}

try {
  await Bun.sleep(700);
  const a = await Player.open('Ironbridge Works', true);
  const b = await Player.open('Coalbrook Mill', false);

  await a.tabTo('patents');
  await Bun.sleep(1500);
  const firsts = (await a.text('.ol-row')).split('|').length;
  check('the first player registers world patents', firsts >= 20, firsts);
  await a.shot('world-patents');
  await a.tabTo('factories');
  await a.button('Share');
  await b.tabTo('factories');
  check('the other player sees the shared factory', (await b.text('.ol-row')).includes('Ironbridge Works'));
  await b.button('Like');
  check('a like counts once', (await b.text('.ol-row')).includes('1 likes') || (await b.text('.ol-row')).includes('1 like'), await b.text('.ol-row .ol-muted'));
  await b.button('Visit');
  await b.tab.until(`${G}.visiting`);
  await b.tab.eval(`${S}.openPanel(null)`);
  await Bun.sleep(1500);
  await b.shot('visiting');
  const visited = await b.tab.eval<{ who: string; buildings: number }>(`({ who: ${G}.visiting, buildings: ${G}.hud.buildings })`);
  check('the visit shows the living factory', visited.buildings > 500, visited);
  const t0 = await b.tab.eval<number>(`${G}.hud.tick`);
  await Bun.sleep(700);
  check('and it runs', (await b.tab.eval<number>(`${G}.hud.tick`)) > t0);
  await b.tab.eval(`${S}.leaveVisit()`);
  await b.tab.until(`!${G}.visiting`);
  check('home again with the own factory', (await b.tab.eval<number>(`${S}.core().hud().buildings`)) === 0);

  // Stock for the seller: keep Locomotives instead of selling them, and one crated machine.
  await a.tab.eval(`(() => { const c = ${S}.core(); const i = c.query(22).map((i) => c.query(20, i)).find((i) => i.name === 'Cloth'); c.command(32, i.i, 12); c.command(34, 10, 2); })()`);
  await a.tab.eval(`${S}.openPanel('online')`);
  await a.sell('Goods', /Cloth/, 60);
  await a.sell('Machine', /Loom/, 90);
  await a.sell('License', /Iron Ingot/, 40);
  await a.shot('listed');

  await b.tab.eval(`${S}.openPanel('online')`);
  const rich = await b.money();
  await b.tabTo('market');
  await b.shot('market');
  for (const what of ['Cloth', 'Loom', 'Iron Ingot']) {
    const row = await b.tab.eval<number>(`[...document.querySelectorAll('.ol-row')].findIndex((r) => r.innerText.includes(${JSON.stringify(what)}) && !r.innerText.includes('Your listing'))`);
    if (row < 0) {
      check(`${what} is on the market`, false, await b.text('.ol-row'));
      continue;
    }
    await b.tab.eval(`document.querySelectorAll('.ol-row')[${row}].setAttribute('data-lot', ${JSON.stringify(what)})`);
    await b.button('Buy', `[data-lot="${what}"]`);
    await b.button('Pay', `[data-lot="${what}"]`);
    await Bun.sleep(900);
  }
  const paid = rich - (await b.money());
  check('the buyer paid 60 + 90 + 40', paid === 190, paid);
  await b.tabTo('mail');
  await b.shot('buyer-mail');
  await b.button('Collect all').catch(() => undefined);
  await Bun.sleep(1000);
  const got = await b.tab.eval(`(() => { const c = ${S}.core(); return { stock: c.query(21).map((w) => [c.query(20, w.item).name, w.n]), looms: c.query(2).find((k) => k.kind === 10).crated }; })()`) as { stock: [string, number][]; looms: number };
  check('the cloth arrived', got.stock.some(([name, k]) => name === 'Cloth' && k >= 1), got);
  check('the loom arrived in a crate', got.looms >= 1, got.looms);

  const before = await a.money();
  await a.tab.eval(`window.__pixembly.store.setState({ paused: true })`);
  const still = await a.money();
  await a.tabTo('mail');
  await a.button('Collect all').catch(() => undefined);
  await Bun.sleep(1200);
  const earned = (await a.money()) - still;
  check('the seller got 190', earned === 190, { earned, before });
  await a.shot('seller-mail');
  await a.tabTo('factories');
  await a.tabTo('mail');
  await Bun.sleep(500);
  check('nothing can be collected twice', (await a.money()) - still === 190);
  check('no page errors', a.tab.problems.length + b.tab.problems.length === 0, [...a.tab.problems, ...b.tab.problems]);
  await a.tab.close();
  await b.tab.close();
} catch (e) {
  failures++;
  console.log(`FAIL stopped: ${(e as Error).message}`);
} finally {
  server.kill();
}
console.log(failures ? `${failures} FAILED` : 'all good');
process.exit(failures ? 1 : 0);
