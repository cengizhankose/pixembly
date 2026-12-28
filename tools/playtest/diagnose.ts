/** Lists what every machine in a save file is doing: bun diagnose.ts <save> [x0,y0,x1,y1] */
import { Core } from '../../web/src/core/core';
import { Kind, Query } from '../../web/src/core/ids';
const wasm = await WebAssembly.compile(await Bun.file(new URL('../../web/public/pixembly.wasm', import.meta.url)).arrayBuffer());
/** Machines that are not simply working, with what they hold. */
export function report(core: Core, x0 = 0, y0 = 0, x1 = 255, y1 = 255): void {
  const name = (i: number) => (i >= 0 && i < 0xffffffff ? core.query(Query.item, i).name : '-');
  const kinds = Object.fromEntries(Object.entries(Kind).map(([k, v]) => [v, k]));
  for (const b of rows(core.buildings(x0, y0, x1, y1).slice())) {
    if (b[2]! < 6) continue;
    const i = core.buildingAt(b[0]!, b[1]!)!;
    console.log(`${kinds[i.kind]} ${i.x},${i.y} status ${i.status} makes ${i.recipe ? name(i.recipe.out) : '-'} holds [${i.buffer.map((s) => `${s.n} ${name(s.item)}`).join(', ')}] out [${i.out.map(name).join(', ')}]`);
  }
}
function* rows(f: Float32Array) {
  for (let i = 0; i < f.length; i += 8) yield f.subarray(i, i + 8);
}
if (import.meta.main) {
  const core = Core.load(wasm, new Uint8Array(await Bun.file(process.argv[2]!).arrayBuffer()));
  const [x0, y0, x1, y1] = (process.argv[3] ?? '0,0,255,255').split(',').map(Number);
  report(core, x0, y0, x1, y1);
}
