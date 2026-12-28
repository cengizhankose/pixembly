# Pixembly: game design

Turkish: [OYUN.md](OYUN.md)

## In one sentence

Build a factory in the Industrial Revolution, run raw materials through machines to invent endless new goods,
patent what you make first, and beat three rival firms at the Great Exhibition of 1851.

## How a game goes

1. **Opening.** A robot arm assembles the logo pixel by pixel.
2. **First five minutes.** Telegrams teach by playing: place an extractor, drag a belt, feed a furnace, deliver
   to a depot. The first Iron Ingot brings the first invention card and the first patent.
3. **Growth.** Charters (below) unlock buildings. The market tires of a product you sell a lot, so new
   inventions always pay.
4. **The race.** Three rivals work on visible targets. File first and they pay you royalties. File late and
   they take a share of your sales until you buy a license.
5. **Finale.** Build the Exhibition Hall, show five of your own patented inventions, and call the jury.
   Lose, and you can come back with better work.
6. **Endless.** Keep the factory and go on.

A first win should take 60 to 90 minutes. That is an estimate from a simulated player, not from people.

## Charters

| # | Name | Goal | Unlocks |
|---|---|---|---|
| 1 | Open for Business | Deliver 10 Iron Ingots | Press, Lathe |
| 2 | The Toolmaker | 10 Iron Plates, 10 Iron Rods, 1 patent | Splitter, Loom |
| 3 | Cottage Industry | 10 Cloth, 10 Planks, 3 patents | Assembler, Tunnel |
| 4 | The Works | 8 Gearboxes, 8 Crates, 6 patents | Sorter, Vat, Express Belt |
| 5 | Age of Steam | 3 Steam Engines, 10 patents | Steam Drive |
| 6 | Dark Satanic Mills | 3 Power Looms, 15 patents | Rail Depot |
| 7 | The Iron Road | 3 Locomotives, 20 patents | Exhibition Hall |
| 8 | The Great Exhibition | 5 of your own patents on show, a higher score than every rival | Endless |

Only goods that reach a depot while their charter is active count.

## Rules

- **Time.** 20 ticks per second, fully deterministic: the same seed and commands give the same game.
- **Map.** 256×256 tiles, eight raw materials: iron ore, copper ore, coal, stone, log, cotton, sand, clay.
  One deposit of each lies near the start.
- **Machines.** Furnace, Press, Lathe and Loom take one input; Assembler and Vat take two. Every machine takes
  every item. Nonsense makes Scrap, which is nearly worthless and cannot be patented.
- **Inventions.** About 130 goods are written by hand. Any other combination goes to the invention engine: a set of
  rules, not a language model, that derives a name, shape, colours and value from the inputs and the
  machine. The same combination gives the same item to every player.
- **Value.** Derived from the inputs, never typed by hand.
- **Market.** Each sale lowers demand for that product and, a little, for its family. Demand recovers over time.
- **Patents.** Cost a fee. Your own add 50% to every sale and earn royalties. A rival's patent costs you 30% of
  sales until you buy the license.
- **Contracts.** Up to three customers at a time pay above the market for goods you know how to make.
- **Steam Drive.** Burns coal, coke or charcoal and doubles the speed of machines within three tiles.
- **No dead ends.** Removing a building refunds it in full, and an investor steps in when you are broke.
- **Saves.** Automatic, in the browser. Export and import in Settings.

## Online (optional)

The game is complete without a server. With the registry in `server/` players get world-first patents, visits to
each other's running factories, and a market for licenses, goods and machines.
