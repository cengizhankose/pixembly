# Pixembly registry

Optional server for the online side of Pixembly: world patents, factory visits and a market between players.
The game is complete without it. Bun and `bun:sqlite` only, no npm packages. Nothing is deployed; it runs
locally.

```sh
cd server
bun run start      # http://127.0.0.1:5190
bun test
```

| Env | Default |
|---|---|
| `PIXEMBLY_HOST` | `127.0.0.1` |
| `PIXEMBLY_PORT` | `5190` |
| `PIXEMBLY_DB` | `server/pixembly.sqlite` (git-ignored) |
| `PIXEMBLY_ORIGINS` | `http://127.0.0.1:5180,http://localhost:5180,http://127.0.0.1:5181,http://localhost:5181` |

The web client reads the server address from `localStorage['pixembly.server']`, then `VITE_PIXEMBLY_SERVER`,
then the default above.

## What the server can and cannot vouch for

Saves and money live in the player's browser. A player who edits their save, their localStorage or the
JavaScript can claim any amount of money, any stock and any patent they like, and can register item keys they
never made. **The server cannot detect this and does not pretend to.** Prices are paid from client-side money;
a cheater can buy without really paying.

What the server does own, and enforces:

- **World patents.** The first factory to register an item key is its world inventor, forever. The insert runs
  in an immediate transaction with `ON CONFLICT DO NOTHING`, so two racing registrations give one inventor.
- **Listings.** Only the world inventor may list a license for an item. A listing is open, sold or withdrawn;
  goods and machines sell once, a license sells once per buyer.
- **Settlement.** A trade settles exactly once. Buying writes one trade row (unique per listing and buyer), a
  receipt for the buyer and a payment for the seller, in one transaction. Repeating the buy returns the same
  receipt. Mail is acknowledged with a conditional update, so a repeated or racing acknowledge reports
  `first: false` and changes nothing.

On the honest client the remaining gaps are closed as far as a browser allows: goods and crates go into escrow
(they leave the factory) before a listing is sent; a listing carries a client request id so a lost answer can be
retried without listing twice; a mail is applied to the save, recorded in localStorage, and only then
acknowledged, so a lost acknowledge is never applied twice.

## Accounts

`POST /join {name}` returns a random 256-bit token once. Only its SHA-256 is stored. Names are 3 to 24
characters (letters, digits, spaces, `' & . -`), unique ignoring case and width. Losing the token loses the
factory's identity; there is no recovery.

## Limits

Requests per minute: 300 per address, 120 per token. Five new factories per address per hour. JSON bodies up
to 64 KB, save uploads up to 2 MB and at most once per minute. Origins outside the allowlist get 403. Logs hold
method, path, status and duration only: no headers, tokens or bodies.

## API

Authenticated routes need `Authorization: Bearer <token>`. Errors are `{error}` with a status code. Wire types
are in `web/src/online/types.ts`, shared by the server and the client.

| Route | |
|---|---|
| `GET /health` | |
| `POST /join` | `{name}` → `{token, factory}` |
| `GET /me` | own profile |
| `GET /factories?sort=newest\|patents&q=&limit=&offset=` | shared factories |
| `PUT /factories/me/snapshot` | save bytes, `application/octet-stream` |
| `GET /factories/:id/snapshot` | save bytes to visit |
| `POST /factories/:id/like` | once per visitor, never your own |
| `POST /patents` | `ItemMeta` → `{patent, first}` |
| `GET /patents/recent`, `GET /patents/mine` | world firsts |
| `GET /listings?kind=&q=`, `GET /listings/mine`, `GET /listings/:id` | browse hides recipes; the detail has them |
| `POST /listings` | `{requestId, price, lot}` |
| `POST /listings/:id/buy`, `POST /listings/:id/cancel` | idempotent |
| `GET /mail`, `POST /mail/:id/ack` | `{pending, recent}`; ack → `{mail, first}` |

A goods or license lot carries its recipe: crafting steps bottom-up down to raw resources. The buyer's client
replays it with the `learn` command and refuses the trade when the resulting key differs from the listing.
