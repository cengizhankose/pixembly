# The public site

`site/` is the small Bun server behind https://pixembly.cengizhankose.com: it serves the built game, asks for an
email address before play, takes feedback, and shows the owner an inbox. A copy you build yourself has none
of this: the client half is compiled in only when `VITE_PIXEMBLY_SITE=1`.

Not to be confused with `server/`, the optional registry for visits and trade.

## API

JSON in and out, same origin only. Errors are `{ "error": "text a player can read" }`.

| Route | Does |
|---|---|
| `GET /api/session` | `{ "email": string \| null, "track": boolean \| null }`. Renews the cookie of a known player. `track`: the player's choice about play history, `null` when never asked or when storage is down |
| `POST /api/join` `{ email, news, track }` | Remembers the player (again), sets the cookie, returns `{ email, track }`. `track` replaces any earlier choice; left out, it changes nothing; `false` also deletes the play history kept so far. 400 bad address, 429 too many, 503 storage down |
| `POST /api/consent` `{ track }` | Changes the choice. `false` also deletes the play history kept so far. 204. 400 not a boolean, 401 signed out, 503 |
| `POST /api/track` `{ visit, since, away, context, seconds, events }` | Adds to the play history. 204. 400 malformed, 401 signed out, 403 no consent (the client stops), 429, 503 |
| `GET /api/online` | `{ "online": number }`: players whose game asked in the last 100 seconds, this one included. 401 signed out. The game asks every 45 seconds while a factory is on screen. Counts everybody, whatever they chose about play history, so who is online stays in the server's memory: never stored, logged or shown. One count per server process, so it needs the app to run as one instance |
| `POST /api/leave` | Clears the cookie. 204 |
| `POST /api/feedback` `{ kind, text, context }` | `kind`: `bug`, `idea`, `hello`. `text`: 1 to 4000 characters. `context`: the object below. 204. 401 signed out, 429, 503 |
| `GET /pixembly.wasm` | The game engine. 401 without the cookie |
| `GET /privacy` | Privacy notice, English and Turkish |
| `/inbox` | The owner's page, behind `INBOX_PASSWORD` |

`context`: `{ screen: 'title' | 'game', charter, minutes, inventions, buildings, viewport, touch }`, numbers or null, and `build`, the time the page was built.
The server adds the browser's user agent. The form says that these are sent.

### Play history

Only for players who said yes, and the game is the same for those who say no. The server checks the choice on every
`/api/track`; the client sends nothing without a yes.

- `visit`: a UUID made by the client for one page load; a tab hidden for over 30 minutes starts a new one.
- `since`: milliseconds between the start of the visit and the request.
- `away`: milliseconds since the page was last in use, 0 while it is. The visit ends there.
- `context`: as for feedback. The latest one is kept, except that one without a factory never replaces one with.
- `seconds`: how long the page has been in use in this visit so far: visible, with input in the last 5 minutes. It never
  goes down.
- `events`: 0 to 50 of `{ n, name, value, ago }`. `n`: 0, 1, 2… within the visit, so a request sent twice counts once.
  `ago`: milliseconds between the event and the request. `value`: string
  up to 80 characters, integer, or null.

| `name` | `value` |
|---|---|
| `factory` | `new` or `continue` |
| `charter` | number of the charter just fulfilled |
| `invention`, `patent` | the item's name |
| `won`, `jury_lost` | null |
| `panel` | the panel opened, as in `Panel` |

The client sends on the first event, then at most every 30 seconds while the page is in use (with no events too, so
the visit's end is known), and once when the page is hidden or closed or 5 minutes pass without input. The next input
resumes it. A failed request is retried with the next one;
at most 200 events wait. Nothing is written to the browser's storage. Nothing is tracked while visiting another factory.

The cookie `pixembly` is HttpOnly and signed, and lasts 400 days. It is checked without the database, so players
who joined can play while storage is down.

An address is checked for shape, not for ownership: no confirmation mail is sent. So before the first news mail,
ask each address once to confirm.

## Data

Postgres: `players` (address, news and play history choices and when they were made, first and last visit), `feedback`,
`visits` (player, start, last sign of life, visible seconds, context) and `events` (visit, time, name, value).
Deleting a player in the inbox deletes all of it. Visits and their events are deleted after 180 days. No IP addresses
are stored.

## Run it

```sh
cd web && VITE_PIXEMBLY_SITE=1 bun run build
cd ../site && DATABASE_URL=postgres://... SESSION_SECRET=... INBOX_PASSWORD=... bun run server.ts   # :3000
bun test        # needs TEST_DATABASE_URL
```
