/** The bot on the bare Wasm core: proves that the whole game can be won, and how long it takes. */
import { Core } from '../../web/src/core/core';
import { Op, Query } from '../../web/src/core/ids';
import { Bot, type Hands } from './bot';

const wasm = await WebAssembly.compile(await Bun.file(new URL('../../web/public/pixembly.wasm', import.meta.url)).arrayBuffer());
const seeds = (process.argv[2] ?? '1,2,3').split(',').map(Number);
let failed = 0;

for (const seed of seeds) {
  let core = Core.create(wasm, seed);
  const verbose = seeds.length === 1;
  const seen = new Map<number, number>();
  const hands: Hands = {
    place: async (k, x, y, d) => core.command(Op.place, k, x, y, d),
    remove: async (x, y) => core.command(Op.remove, x, y),
    patent: async (i) => core.command(Op.patent, i),
    accept: async (s) => core.command(Op.acceptContract, s),
    judge: async () => core.command(Op.judge),
    wait: async (t) => {
      core.step(t);
      for (const e of core.events()) seen.set(e[0], (seen.get(e[0]) ?? 0) + 1);
    },
    map: async () => core.map(),
    hud: async () => core.hud(),
    charter: async () => core.query(Query.charter),
    item: async (i) => core.query(Query.item, i),
    inventions: async () => core.query(Query.inventions),
    kinds: async () => core.query(Query.kinds),
    contracts: async () => core.query(Query.contracts),
    exhibition: async () => core.query(Query.exhibition),
    building: async (x, y) => core.buildingAt(x, y),
    log: async (l) => {
      if (verbose) console.log(`  ${l}`);
    },
  };
  const bot = new Bot(hands);
  try {
    await bot.play(Number(process.argv[3] ?? 240));
    const h = core.hud();
    console.log(`seed ${seed}: won at minute ${(h.tick / 1200).toFixed(1)}; charters at ${bot.milestones.map((m) => m.minute).join(', ')}`);
  } catch (e) {
    failed++;
    const h = core.hud();
    console.log(`seed ${seed}: FAILED at minute ${(h.tick / 1200).toFixed(1)}, charter ${h.charter}, money ${Math.round(h.money)}: ${(e as Error).message}`);
    console.log(JSON.stringify(core.query(Query.charter).goals));
    await Bun.write(`/tmp/pixembly-stuck-${seed}.save`, core.save());
  }
  const save = core.save();
  if (process.env.KEEP) await Bun.write(`${process.env.KEEP}/seed-${seed}.pixembly`, save);
  const again = Core.load(wasm, save);
  core.step(500);
  again.step(500);
  if (Buffer.compare(Buffer.from(core.save()), Buffer.from(again.save())) !== 0) {
    failed++;
    console.log(`seed ${seed}: a loaded save plays differently`);
  }
  const h = core.hud();
  console.log(`  ${h.buildings} buildings, ${h.inventions} inventions, ${h.patents} patents, save ${(save.length / 1024).toFixed(0)} KB, events ${JSON.stringify(Object.fromEntries(seen))}`);
  again.drop();
  core.drop();
}
process.exit(failed ? 1 : 0);
