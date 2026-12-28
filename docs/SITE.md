# The public site

`site/` is the small Bun server behind https://pixembly.cengizhankose.com: it serves the built game, asks for an
email address before play, takes feedback, and shows the owner an inbox. A copy you build yourself has none
of this: the client half is compiled in only when `VITE_PIXEMBLY_SITE=1`.

Not to be confused with `server/`, the optional registry for visits and trade.

## API

JSON in and out, same origin only. Errors are `{ "error": "text a player can read" }`.

| Route | Does |
|---|---|
| `GET /api/session` | `{ "email": string \| null }`. Renews the cookie of a known player |
| `POST /api/join` `{ email, news }` | Remembers the player (again), sets the cookie, returns `{ email }`. 400 bad address, 429 too many, 503 storage down |
| `POST /api/leave` | Clears the cookie. 204 |
| `POST /api/feedback` `{ kind, text, context }` | `kind`: `bug`, `idea`, `hello`. `text`: 1 to 4000 characters. `context`: the object below. 204. 401 signed out, 429, 503 |
| `GET /pixembly.wasm` | The game engine. 401 without the cookie |
| `GET /privacy` | Privacy notice, English and Turkish |
| `/inbox` | The owner's page, behind `INBOX_PASSWORD` |

`context`: `{ screen: 'title' | 'game', charter, minutes, inventions, buildings, viewport, touch }`, numbers or null, and `build`, the time the page was built.
The server adds the browser's user agent. The form says that these are sent.

The cookie `pixembly` is HttpOnly and signed, and lasts 400 days. It is checked without the database, so players
who joined can play while storage is down.

An address is checked for shape, not for ownership: no confirmation mail is sent. So before the first news mail,
ask each address once to confirm.

## Data

Postgres, two tables: `players` (address, news consent and when it was given, first and last visit) and `feedback`.
Deleting a player in the inbox deletes their feedback too. No IP addresses are stored.

## Run it

```sh
cd web && VITE_PIXEMBLY_SITE=1 bun run build
cd ../site && DATABASE_URL=postgres://... SESSION_SECRET=... INBOX_PASSWORD=... bun run server.ts   # :3000
bun test        # needs TEST_DATABASE_URL
```
