# Pixembly

An Industrial Revolution factory game with endless inventions. Dig ore, run it through machines on conveyor
belts, invent things nobody has made before, patent them before your rivals do, and win the Great Exhibition.

The whole simulation is written in [Blood](https://blood-lang.org) and compiled to one WebAssembly module with
no imports. TypeScript draws it with WebGL2, plays the sound and shows the interface. There are no image or
audio files.

## Run it

Needs [Bun](https://bun.sh), Blood 0.0.25, and Clang plus `wasm-ld` from LLVM 22 (`brew install llvm@22 lld@22`).

```sh
tools/build.sh              # core/ -> web/public/pixembly.wasm
cd web && bun install
bun run dev                 # http://127.0.0.1:5180
bun run build               # static site in web/dist, runs from any folder
```

Blood is pre-alpha: other versions may not compile this code.

## Test it

```sh
(cd core && blood test)                    # rules
(cd web && bun test)                       # bridge, input, art, sound
bun tools/playtest/core-run.ts 1,2,3       # a bot plays whole games on the bare Wasm core
```

`tools/playtest/` also drives a real Chrome over the DevTools protocol.

## Map

| Path | Holds |
|---|---|
| `core/content/` | Items, recipes, the invention engine |
| `core/economy/` | Market, patents, rivals, charters, contracts, exhibition |
| `core/sim/` | Map, belts, machines, saves, the Wasm surface |
| `web/src/` | Bridge, renderer, interface, sound |
| `server/` | Optional registry: world patents, visits, trade |
| `docs/` | Game design (`OYUN.md`), contracts (`CONTRACT.md`, `WEB.md`) |
