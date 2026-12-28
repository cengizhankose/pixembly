# Pixembly technical contract

Game rules: `docs/OYUN.md`. This file fixes the seams between modules. Change it before changing a seam.

## Shape

Same split every shipped Blood game uses (bloodbath, only-blood, blood-body-run): all rules in one
freestanding `wasm32-unknown-unknown` module with zero host imports; the browser only draws, plays
sound, and forwards input. Blood Wasm is single-threaded (anomalyco/blood#1754), so the sim is
designed for one thread: flat arrays, no allocation in the tick loop.

| Path | Owns |
|---|---|
| `core/types.blood` | Shared constants, `Item`, ids |
| `core/content/` | `Catalog`: items, recipes, invention engine, names |
| `core/economy/` | `Economy`: market, patents, rivals, charters, contracts, exhibition |
| `core/sim/` | `World`: map, buildings, belts, tick, save, and `abi.blood` (all `px_*` exports) |
| `web/src/core/` | The only code that touches Wasm |
| `web/src/render/` | WebGL2 renderer, pixel atlas, camera |
| `web/src/ui/` | React DOM interface |
| `web/src/audio/` | WebAudio synthesis |
| `server/` | Optional Bun + SQLite registry |

Dependency direction: `sim -> economy -> content -> types`. Never backwards.

## Ids

- Direction `0 N, 1 E, 2 S, 3 W`. Buildings store their output direction. `+x` east, `+y` south.
- Item index `u32`: position in the catalog of this save. `NONE = 0xFFFFFFFF`. Raw resources are 0..7 in
  the order iron_ore, copper_ore, coal, stone, log, cotton, sand, clay. Curated items follow in fixed order.
- Item `key: u64`: identity across all players. Raw/curated: FNV-1a of the ASCII id. Invented:
  hash of (machine, sorted input keys). Same path gives the same key, name, look and value for everyone.
- Building kinds: 1 belt, 2 splitter, 3 tunnel, 4 sorter, 5 express belt, 6 extractor, 7 furnace,
  8 press, 9 lathe, 10 loom, 11 assembler, 12 vat, 13 depot, 14 steam drive, 15 rail depot,
  16 exhibition hall (3x3, x/y is the top-left tile; all others 1x1).

## Content API (`core/content`)

```
Catalog.new() -> Catalog
Catalog.item(c, i: u32) -> view Item                       // traps on a bad index
Catalog.len(c) -> u32
Catalog.by_key(c, key: u64) -> u32                         // NONE when absent
Catalog.craft(mut c, machine: u32, a: u32, b: u32) -> u32  // finds or invents; b = NONE for one input
Catalog.inputs(machine: u32) -> u32                        // 1 or 2
Catalog.ticks(c, machine: u32, out: u32) -> u32
Catalog.write(c, mut out: std.bytes.Bytes) / Catalog.read(mut r: Reader) -> Option<Catalog>
```

`craft` is commutative in (a, b), total (never fails), and pure with respect to keys: two catalogs that
craft the same thing in a different order agree on key, name, shape, colours, tier and value.

## Economy API (`core/economy`)

```
Economy.new(seed: u32) -> Economy
Economy.step(mut e, mut c: Catalog)                        // once per tick
Economy.produced(mut e, c: Catalog, item: u32)             // a machine finished an item
Economy.delivered(mut e, c: Catalog, item: u32, rail: bool)// an item entered a depot
Economy.exhibit(mut e, c: Catalog, item: u32) -> bool      // hall accepts it
Economy.unlocked(e, kind: u32) -> bool
Economy.spend(mut e, amount: u64) -> bool / Economy.refund(mut e, amount: u64)
Economy.take(mut e, item: u32, n: u32) -> bool             // from the warehouse
Economy.uncrate(mut e, kind: u32) -> bool / Economy.crate(mut e, kind: u32)  // machines from trades
Economy.emit(mut e, ev: i32, a: i32, b: i32, c: i32, d: i32, f: i32)         // the only way to add events
Economy.command(mut e, mut c: Catalog, op, a, b, cc, d) -> i32  // ops 20 and up
Economy.query(e, c: Catalog, what: u32, arg: i32, mut out: std.bytes.Bytes)  // JSON, queries 20 and up
Economy.write / Economy.read                               // as Catalog
Economy.events                                             // Vec<i32>, stride 6, drained by the ABI
```

## Wasm ABI (`core/sim/abi.blood` <-> `web/src/core/`)

Handles are `u64` (BigInt in JS). Buffers belong to the host.

| Export | Meaning |
|---|---|
| `px_new(seed: u32) -> u64`, `px_drop(h)` | World lifecycle |
| `px_step(h, ticks: u32) -> u32` | Advance; returns the tick |
| `px_command(h, op: u32, a: i32, b: i32, c: i32, d: i32) -> i32` | Every mutation. `>= 0` ok, `< 0` an error code |
| `px_check(h, kind, x, y, dir) -> i32` | Placement dry run, same error codes |
| `px_map(h, out: [u32]) -> u32` | 256*256 tiles: `deposit+1` (0 none) in bits 0..7, variant in 8..15 |
| `px_buildings(h, x0, y0, x1, y1, out: [f32]) -> u32` | Visible buildings, stride 8 |
| `px_items(h, x0, y0, x1, y1, alpha: f32, out: [f32]) -> u32` | Visible moving items, stride 8 |
| `px_hud(h, out: [f64]) -> u32` | Fixed fields below |
| `px_events(h, out: [i32]) -> u32` | Drains events, stride 6 |
| `px_query(h, what: u32, arg: i32) -> u32`, `px_query_read(h, out: [u8]) -> u32` | JSON length, then bytes |
| `px_save(h) -> u32`, `px_save_read(h, out: [u8]) -> u32`, `px_load(bytes: [u8]) -> u64` | Versioned, checksummed; 0 on a bad file |

`px_buildings`: `x, y, kind, dir, shape, status, progress, id`. Belt shape: 0 straight, 1 curve from the
left side, 2 curve from the right side. Tunnel shape: 0 entrance, 1 exit. Status: 0 idle, 1 working,
2 blocked, 3 no fuel. Bit 8 of status (value 256) marks a machine boosted by a Steam Drive.

`px_items`: `x, y, shape, c0, c1, c2, item, id_of_carrier`. `x, y` is the item centre in tiles.
Colours are `0xRRGGBB` integers in an `f32` (exact below 2^24). `alpha` in 0..1 extrapolates within a tick
and must not move an item that is stuck.

`px_hud`: 0 money, 1 tick, 2 inventions, 3 own patents, 4 active charter (1..8, 9 = endless), 5 charter
progress 0..1, 6 income per minute, 7 royalties per minute, 8 warehouse units, 9 unlocked-kind bitmask,
10 patentable now, 11 exhibition won (0/1), 12 buildings, 13 items on belts.

### Commands

| op | Args | |
|---|---|---|
| 1 place | kind, x, y, dir | 2 remove: x, y |
| 3 rotate | x, y, dir or -1 | 4 configure: x, y, item (sorter filter, NONE as -1) |
| 20 patent | item | 21 license: item (buy from a rival) |
| 22 keep | item, 0/1 | 23 sell: item, count or -1 |
| 24 accept contract | slot | 25 decline contract: slot |
| 26 judge | | 27 withdraw exhibit: slot. Jury needs five exhibits |
| 30 grant | amount (may be negative; never below 0 money) | 31 withdraw: item, n (warehouse -> trade) |
| 32 deposit | item, n (trade -> warehouse) | 33 learn: machine, a, b -> item index, without an invention |
| 34 crate add | kind, n | 35 crate take: kind, n |
| 36 pack | x, y: building goes into a crate, no refund | 37 world: item, 0 none / 1 you are world inventor / 2 licensed from a player |

30 to 37 exist for online trade. `place` uses a crated machine before it charges money. World inventor
adds 10% to the sale price; a player's license gives the +50% of a patent without owning it.

Errors: -1 out of bounds, -2 occupied, -3 needs a deposit, -4 not enough money, -5 locked, -6 nothing
there, -7 not allowed, -8 already done, -9 missing item, -10 bad argument.

### Queries (JSON)

| what | Returns |
|---|---|
| 1 building at `arg = y * 256 + x` | `{id,kind,x,y,dir,status,progress,recipe:{out,a,b}|null,buffer:[{item,n}],out:[item],filter,boosted,fuel}` or `null` |
| 2 kinds | `[{kind,name,cost,unlocked,needs_item,crated}]` (`needs_item` NONE when nothing is needed) |
| 20 item | `{i,key(hex string),name,shape,colors:[3],tier,value,price,demand,raw,scrap,curated,machine,a,b,owner,made,stock,keep,fee,license,licensed,patentable}`; `owner` 0 none, 1 you, 2..4 rivals; `made` and `keep` are booleans |
| 21 warehouse | `[{item,n,keep}]` |
| 22 inventions | item indices, newest first |
| 23 charter | `{n,title,text,goals:[{label,item,have,need}],unlocks:[kind],bonus}` |
| 24 contracts | `[{slot,customer,item,need,have,pay,accepted,expires}]` (expires -1 once accepted) |
| 25 rivals | `[{id,name,firm,color,patents,score,target,progress}]` (percent) |
| 26 exhibition | `{exhibits:[item],points:[n],score,rival_scores:[3],ready,won,retry_in}`; `points` has one number per exhibit, same order (25 per tier plus 3 x sqrt(value)); `score` adds 8% per family beyond the first; `retry_in` in ticks |
| 27 stats | `{played_ticks,earned,royalties,delivered,best_item,series:[..]}` |

### Events (`type, a, b, c, d, e`)

1 built kind,x,y · 2 removed kind,x,y · 3 produced item,x,y · 4 invention item,x,y · 5 patented item ·
6 rival patent rival,item · 7 charter done n · 8 contract new slot · 9 contract done slot,pay ·
10 contract expired slot · 11 sold item,amount · 12 won score · 13 rival progress rival,item,percent ·
14 rotated x,y · 15 lost jury score,best rival score ·
16 investor grant amount.

## Budgets

- 20,000 belts plus 2,000 machines: one tick under 4 ms in Wasm on an M1 Pro.
- Zero heap allocations in `World.step` after warm-up, except when something new is invented.
- 60 fps while panning a full screen of factory at default zoom.

## Checks

`tools/build.sh` compiles Wasm; `blood test` in `core/`; `bun test` in `web/`. Screen testing runs on
logan only (`chrome-agent`, port 9335), never on sinos.
