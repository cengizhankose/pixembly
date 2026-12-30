/** The public site in a real browser: gate, play, feedback, coming back, the owner's inbox. */
import { mkdirSync } from 'node:fs';
import { Tab } from './cdp';

// `early` is the cookie of a player who joined before anyone was asked about play history.
const [url = 'http://127.0.0.1:47834/?test', out = '/tmp/pixembly-site', password = 'test', early = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const S = 'window.__pixembly.session';
const G = 'window.__pixembly.store.getState()';
let failures = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` ${JSON.stringify(detail)}`}`);
};
const button = async (t: Tab, label: RegExp) => {
  await t.until(`[...document.querySelectorAll('button')].some((b) => ${label}.test(b.innerText || b.getAttribute('aria-label')) && b.getBoundingClientRect().width && !b.disabled)`);
  await t.eval(`(() => { document.querySelector('[data-hit]')?.removeAttribute('data-hit'); [...document.querySelectorAll('button')].find((b) => ${label}.test(b.innerText || b.getAttribute('aria-label')) && b.getBoundingClientRect().width && !b.disabled).setAttribute('data-hit', ''); })()`);
  await t.clickOn('[data-hit]');
};
const tracked = (t: Tab) => t.eval<number>(`performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/api/track')).length`);
const share = `[...document.querySelectorAll('label')].find((l) => /share how i play/i.test(l.innerText))`;
const engine = (t: Tab) => t.eval<number>(`performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.wasm')).length`);

for (const [w, h, name, mobile] of [[1440, 900, 'desktop', false], [1024, 640, 'small', false], [390, 844, 'phone', true]] as const) {
  const t = await Tab.open(url, w, h, mobile, true);
  await t.until(`document.querySelector('input[type=email]')`);
  await Bun.sleep(4500);
  await t.shot(`${out}/${name}-1-gate.png`);
  check(`${name}: the engine is not even requested before the address`, (await engine(t)) === 0);
  check(`${name}: no way to a factory`, await t.eval(`!document.querySelector('[data-new-factory]')`));
  await t.clickOn('input[type=email]');
  await t.send('Input.insertText', { text: 'not an address' });
  await button(t, /start playing/i);
  await Bun.sleep(400);
  check(`${name}: a bad address is refused in words`, await t.eval(`!!document.querySelector('[role=alert]')?.innerText || !document.querySelector('input[type=email]').checkValidity()`));
  await t.shot(`${out}/${name}-2-error.png`);
  check(`${name}: Start playing needs no scrolling`, await t.eval(`[...document.querySelectorAll('button')].find((b) => /start playing/i.test(b.innerText)).getBoundingClientRect().bottom <= innerHeight`));
  check(`${name}: nothing is ticked for the player`, (await t.eval(`document.querySelectorAll('input[type=checkbox]:checked').length`)) === 0);
  const agrees = name === 'desktop';
  if (agrees) {
    await t.eval(`${share}.setAttribute('data-share', '')`);
    await t.clickOn('[data-share] input');
    check(`${name}: the box takes the tick`, await t.eval(`${share}.querySelector('input').checked`));
  }
  await t.eval(`document.querySelector('input[type=email]').select()`);
  await t.send('Input.insertText', { text: `${name}@example.com` });
  await button(t, /start playing/i);
  await t.until(`document.querySelector('[data-new-factory]:not([disabled])')`);
  await Bun.sleep(300);
  await t.shot(`${out}/${name}-3-menu.png`);
  await t.clickOn('[data-new-factory]');
  await t.until(`${G}.screen === 'game' && ${G}.hud?.tick > 10`);
  await Bun.sleep(600);
  const count = await t.eval<string>(`document.querySelector('.online-stat')?.textContent ?? ''`);
  // Each size is another player, and they follow each other within the 100 seconds.
  check(`${name}: the top bar counts who is online`, parseInt(count) >= { desktop: 1, small: 2, phone: 3 }[name], count);
  check(`${name}: the top bar still fits`, await t.eval(`[...document.querySelectorAll('.topbar > *, .topbar button')].every((e) => { const r = e.getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; }) && document.querySelector('.topbar').getBoundingClientRect().bottom <= document.querySelector('.left-col').getBoundingClientRect().top`));
  await t.shot(`${out}/${name}-4-game.png`);
  await button(t, /feedback/i);
  await t.until(`document.querySelector('textarea')`);
  await t.clickOn('textarea');
  await t.send('Input.insertText', { text: 'Belts n p c e 1 2 3 should sing.\nSecond line <b>x</b>' });
  for (const k of ['p', 'n', ' ', '1', 'x']) await t.key(k, k === ' ' ? 'Space' : undefined);
  await Bun.sleep(200);
  check(`${name}: typing stays in the letter`, (await t.eval(`${G}.panel`)) === 'feedback' && (await t.eval(`${G}.tool`)) === null);
  await t.shot(`${out}/${name}-5-feedback.png`);
  await t.key('Escape');
  await Bun.sleep(200);
  check(`${name}: Esc closes it`, (await t.eval(`${G}.panel`)) === null);
  await button(t, /feedback/i);
  await t.until(`document.querySelector('textarea')?.value.startsWith('Belts')`);
  check(`${name}: the draft waited`, true);
  await button(t, /^send/i);
  await t.until(`!document.querySelector('textarea') || document.querySelector('textarea').value === ''`);
  await Bun.sleep(400);
  await t.shot(`${out}/${name}-6-thanks.png`);
  await t.eval(`${S}.openPanel('notebook')`);
  await Bun.sleep(500);
  check(`${name}: play history is ${agrees ? 'sent' : 'not sent'}`, (await tracked(t)) > 0 === agrees, await tracked(t));
  await t.eval(`${S}.openPanel(null); ${S}.saveNow()`);
  await t.until(`${G}.lastSave`);
  await t.go(url);
  await t.until(`document.querySelector('[data-new-factory]:not([disabled])')`);
  check(`${name}: back without the gate, factory kept`, (await t.eval(`${G}.hasSave`)) === true);
  const wide = await t.eval<number>('document.documentElement.scrollWidth - innerWidth');
  check(`${name}: nothing scrolls sideways`, wide <= 0, wide);
  check(`${name}: no page errors`, t.problems.length === 0, t.problems);
  await t.close();
}

if (early) {
  const t = await Tab.open('about:blank', 390, 844, true, true);
  await t.send('Network.setCookie', { name: 'pixembly', value: early, url: new URL('/', url).href, httpOnly: true });
  await t.go(url);
  await t.until(`document.querySelector('[data-new-factory]:not([disabled])')`);
  await Bun.sleep(4500);
  await t.shot(`${out}/early-1-ask.png`);
  check('early player: asked, and nothing is sent before the answer', (await t.eval<boolean>(`/share how|how you play/i.test(document.body.innerText)`)) && (await tracked(t)) === 0);
  await button(t, /^(yes|share|sure)/i);
  await Bun.sleep(800);
  await t.go(url);
  await t.until(`document.querySelector('[data-new-factory]:not([disabled])')`);
  await Bun.sleep(500);
  check('early player: asked once only', !(await t.eval(`[...document.querySelectorAll('button')].some((b) => /^no/i.test(b.innerText))`)));
  await t.eval(`${S}.openPanel('settings')`);
  await t.until(share);
  check('early player: Settings shows the yes', await t.eval(`${share}.querySelector('input').checked`));
  await t.eval(`${share}.scrollIntoView({ block: 'center' })`);
  await Bun.sleep(400);
  await t.shot(`${out}/early-2-settings.png`);
  await t.eval(`${share}.setAttribute('data-share', '')`);
  await t.clickOn('[data-share] input');
  await Bun.sleep(800);
  check('early player: switched off', !(await t.eval(`${share}.querySelector('input').checked`)));
  const before = await tracked(t);
  await t.eval(`${S}.openPanel('help')`);
  await Bun.sleep(800);
  check('early player: silence after switching off', (await tracked(t)) === before);
  check('early player: no page errors', t.problems.length === 0, t.problems);
  await t.close();
}

// An empty password skips the owner's side, for runs against the live site.
if (password) {
  const o = await Tab.open(new URL('/inbox', url).href, 1200, 900, false, true);
  await o.until(`!document.getElementById('login').hidden`);
  await o.clickOn('#password');
  await o.send('Input.insertText', { text: password });
  await o.clickOn('#login button');
  await o.until(`!document.getElementById('box').hidden && document.querySelectorAll('#list li').length >= 3`);
  check('the inbox shows the letters as plain text', await o.eval(`document.querySelector('#list .text').innerText.includes('<b>x</b>') && !document.querySelector('#list b')`));
  await o.shot(`${out}/inbox.png`);
  await button(o, /^etkinlik/i);
  await Bun.sleep(300);
  const text = await o.eval<string>(`document.getElementById('box').innerText`);
  check('activity: only the player who agreed', text.includes('desktop@example.com') && !/(small|phone|early)@example/.test(text));
  await o.shot(`${out}/activity.png`);
  await o.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await Bun.sleep(300);
  const over = await o.eval<number>('document.documentElement.scrollWidth - innerWidth');
  check('activity: fits a phone', over <= 0, over);
  await o.shot(`${out}/activity-phone.png`);
  await o.close();
}
console.log(failures ? `${failures} FAILED` : 'all good');
process.exit(failures ? 1 : 0);
