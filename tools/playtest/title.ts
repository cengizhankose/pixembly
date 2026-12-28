/** Title screen at the sizes people use. */
import { mkdirSync } from 'node:fs';
import { Tab } from './cdp';
const [url = 'http://127.0.0.1:5181/?test', out = '/tmp/pixembly-title'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const [w, h, name] of [[1440, 900, 'desktop'], [1024, 640, 'small'], [390, 844, 'phone']] as const) {
  const t = await Tab.open(url, w, h, w < 500);
  await Bun.sleep(1500);
  await t.shot(`${out}/${name}-early.png`);
  await Bun.sleep(6000);
  await t.shot(`${out}/${name}.png`);
  console.log(name, await t.fps(2), t.problems);
  await t.close();
}
