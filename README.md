# Pixembly

A factory game set in the Industrial Revolution, with endless inventions. Dig ore, run it through machines on
conveyor belts, make things nobody has made before, patent them before your rivals do, and win the Great
Exhibition of 1851.

**[Play it in your browser](https://pixembly.cengizhankose.com)**. Free, nothing to install. The site asks for an email
address first ([why](https://pixembly.cengizhankose.com/privacy)); a copy you run yourself does not.

![A clay pot goes through a loom, and the game invents and offers to patent a new item](docs/media/gameplay.gif)

- **Every machine takes every item.** About 130 goods are written by hand. For anything else a rule-based engine
  works out a name, a look and a value. There is no language model in the game.
- **Patents are a race.** Three rival firms work on their own inventions while you build.
- **Eight charters** lead from the first iron ingot to the Exhibition Hall, then endless mode.
- **No image or audio files.** Every sprite and every sound is made by code.

| | |
|---|---|
| ![The Exhibition Hall, fed by conveyor belts](docs/media/exhibition.png) | ![An invention card reading: A true invention, Fluted Stone Column](docs/media/invention.png) |

Best with a mouse and keyboard; it also fits phone screens. F1 in the game lists every control.

## How it is built

All the rules are written in [Blood](https://blood-lang.org), a new systems language, and compiled to one
WebAssembly module of 426 KB (about 140 KB gzipped) with no host imports. TypeScript draws the factory with
WebGL2, plays the sound and shows the interface in React.

The simulation is flat arrays on one thread, because Blood's WebAssembly output has no threads yet. A test
factory with 20,016 belts and 2,000 machines takes about 0.45 ms per tick on an Apple M4 Pro, and the game
runs 20 ticks per second.

Pixembly was written by AI coding agents (Claude) under the direction of
[Cengizhan Köse](https://cengizhankose.com), who came up with the game and made the calls. The design is in
[docs/GAME.md](docs/GAME.md) and the contracts the agents worked against are in
[docs/CONTRACT.md](docs/CONTRACT.md) and [docs/WEB.md](docs/WEB.md).

| Path | Holds |
|---|---|
| `core/content/` | Items, recipes, the invention engine |
| `core/economy/` | Market, patents, rivals, charters, contracts, exhibition |
| `core/sim/` | Map, belts, machines, saves, the Wasm surface |
| `web/src/` | Bridge, renderer, interface, sound |
| `site/` | The public site: serves the game, asks for an address, takes feedback ([docs/SITE.md](docs/SITE.md)) |
| `server/` | Optional registry: world patents, factory visits, trade. Not running on the public site |

## Run it yourself

Needs [Bun](https://bun.sh). The compiled `web/public/pixembly.wasm` is in the repo.

```sh
cd web && bun install
bun run build && bun run play    # http://127.0.0.1:5181
```

`web/dist` is a static site and runs from any folder or web server. `bun run dev` starts the development server.

## Change the rules

`core/` needs Blood 0.0.25 plus Clang and `wasm-ld` from LLVM 22 (`brew install llvm@22 lld@22`; elsewhere set
`BLOOD_CC` and `BLOOD_WASM_LD`). Blood is pre-alpha: other versions may not compile this code.

```sh
tools/build.sh                   # core/ -> web/public/pixembly.wasm
```

## Test it

```sh
(cd core && blood test)                    # rules
(cd web && bun test)                       # bridge, input, art, sound
(cd server && bun test)                    # registry
(cd site && TEST_DATABASE_URL=postgres://... bun test)   # public site, needs an empty Postgres database
bun tools/playtest/core-run.ts 1,2         # a bot plays whole games on the bare Wasm core
```

`tools/playtest/remote.sh` runs the same bot with real mouse and keyboard events in Chrome on another computer:
`screen-run.ts` (a whole game), `tour.ts` (every panel, three screen sizes), `online.ts` (two players trade).

## Known limits

- Nobody has timed a full game played by a person yet. The 60 to 90 minutes in the design is an estimate.
- The bot wins on most maps it was tried on. On two (seeds 3 and 8) it found no room for its Exhibition Hall.
- The registry cannot stop cheating: saves and money live in the player's browser. See
  [server/README.md](server/README.md).

Bug reports and ideas are welcome in the issues, or through "Give feedback" in the game.

## License

[MIT](LICENSE). The Wasm module contains parts of Blood's standard library, also MIT; its license and notices are
in [licenses/blood](licenses/blood). The fonts, Pixelify Sans and Jersey 10, come from npm under the SIL Open
Font License.
