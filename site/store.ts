import type { SQL } from 'bun';

export type Kind = 'bug' | 'idea' | 'hello';

export interface FeedbackRow {
  id: number;
  kind: Kind;
  text: string;
  context: Record<string, unknown>;
  created_at: string;
  done_at: string | null;
  email: string;
}
export interface PlayerRow {
  id: number;
  email: string;
  news: boolean;
  /** The play history choice; null when never asked. */
  track: boolean | null;
  created_at: string;
  last_seen_at: string;
  feedback: number;
  visits: number;
}
export interface VisitRow {
  id: number;
  email: string;
  started_at: string;
  seen_at: string;
  seconds: number;
  context: Record<string, unknown>;
  /** Seen in the last 90 seconds. */
  live: boolean;
  /** All kept for the visit; `events` holds the first EVENTS_SHOWN. */
  count: number;
  /** `[name, value, time]`, in the order the client numbered them. */
  events: [string, string | null, string][];
}
/** Over the visits seen in the last 7 days. */
export interface Summary {
  visits: number;
  players: number;
  /** Median seconds in use, null without visits. */
  median: number | null;
  /** `finished[i]`: of those players, how many ever finished at least charter i + 1; the last one counts the winners. */
  finished: number[];
}
export interface Seen {
  email: string;
  track: boolean | null;
}
export interface TrackEvent {
  /** 0, 1, 2… within the visit: the same number twice is the same event. */
  n: number;
  name: string;
  value: string | number | null;
  ago: number;
}

export const EVENTS_PER_VISIT = 2000;
export const CHARTERS = 8;
export const KEEP_DAYS = 180;
const VISITS_SHOWN = 200;
const EVENTS_SHOWN = 500;

export class Store {
  constructor(private readonly sql: SQL) {}

  async migrate(): Promise<void> {
    await this.sql`create table if not exists players (
      id integer generated always as identity primary key,
      email text not null unique,
      news_at timestamptz,
      created_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now()
    )`;
    // Rows from before play history keep null: never asked.
    await this.sql`alter table players add column if not exists track boolean, add column if not exists track_at timestamptz`;
    await this.sql`create table if not exists feedback (
      id integer generated always as identity primary key,
      player_id integer not null references players(id) on delete cascade,
      kind text not null check (kind in ('bug', 'idea', 'hello')),
      text text not null,
      context jsonb not null,
      created_at timestamptz not null default now(),
      done_at timestamptz
    )`;
    await this.sql`create index if not exists feedback_player on feedback(player_id)`;
    // `client` is made by the browser, so it is only unique per player: another player sending it gets a visit of their own.
    await this.sql`create table if not exists visits (
      id integer generated always as identity primary key,
      player_id integer not null references players(id) on delete cascade,
      client uuid not null,
      started_at timestamptz not null default now(),
      seen_at timestamptz not null default now(),
      seconds integer not null default 0,
      context jsonb not null,
      events integer not null default 0,
      unique (player_id, client)
    )`;
    await this.sql`create index if not exists visits_started on visits(started_at)`;
    await this.sql`create index if not exists visits_seen on visits(seen_at)`;
    await this.sql`create table if not exists events (
      id bigint generated always as identity primary key,
      visit_id integer not null references visits(id) on delete cascade,
      n integer not null,
      at timestamptz not null,
      name text not null,
      value text,
      unique (visit_id, n)
    )`;
  }

  /**
   * Coming back never withdraws an earlier yes to news; that takes a request. A play history choice replaces the
   * earlier one, null leaves it, and no also deletes the history kept so far, as /api/consent does: same statements,
   * same order, so a /api/track holding the player's row is waited for and then deleted too.
   */
  async join(email: string, news: boolean, track: boolean | null): Promise<{ id: number; track: boolean | null }> {
    return this.sql.begin(async (tx) => {
      const [row] = await tx`insert into players (email, news_at, track, track_at)
        values (${email}, case when ${news}::boolean then now() end, ${track}::boolean, case when ${track}::boolean is not null then now() end)
        on conflict (email) do update set last_seen_at = now(), news_at = coalesce(players.news_at, excluded.news_at),
          track = coalesce(excluded.track, players.track), track_at = coalesce(excluded.track_at, players.track_at)
        returning id, track`;
      if (track === false) await tx`delete from visits where player_id = ${row.id}`;
      return row;
    });
  }

  async seen(id: number): Promise<Seen | null> {
    const [row] = await this.sql`update players set last_seen_at = now() where id = ${id} returning email, track`;
    return row ?? null;
  }

  /** False when the player no longer exists. No also deletes the play history kept so far. */
  async consent(player: number, track: boolean): Promise<boolean> {
    return this.sql.begin(async (tx) => {
      const rows = await tx`update players set track = ${track}::boolean, track_at = now() where id = ${player} returning id`;
      // A separate statement, so it also sees a visit that a /api/track holding the player's row committed meanwhile.
      if (rows.length === 1 && !track) await tx`delete from visits where player_id = ${player}`;
      return rows.length === 1;
    });
  }

  /**
   * Adds to the play history when the player said yes. An event number already kept is skipped; events past
   * EVENTS_PER_VISIT are dropped. The player's row stays locked until the end, so a withdrawal waits for this and
   * then deletes it too; the visit's row serializes requests of one visit.
   * `since`: milliseconds since the visit started; `away`: since the page was last in use. The context replaces the stored one, except that one without a
   * charter never replaces one with.
   */
  async track(player: number, client: string, since: number, away: number, context: Record<string, unknown>, seconds: number, events: TrackEvent[]): Promise<'kept' | 'refused' | 'gone'> {
    return this.sql.begin(async (tx) => {
      const [p] = await tx`select track from players where id = ${player} for share`;
      if (!p) return 'gone';
      if (p.track !== true) return 'refused';
      const started = Math.max(since, away, ...events.map((e) => e.ago));
      const [v] = await tx`insert into visits (player_id, client, started_at, seen_at, seconds, context)
        values (${player}, ${client}::uuid, now() - ${started}::float8 * interval '1 millisecond', now() - ${away}::float8 * interval '1 millisecond', ${seconds}, ${context}::jsonb)
        on conflict (player_id, client) do update set seen_at = greatest(visits.seen_at, excluded.seen_at),
          started_at = least(visits.started_at, excluded.started_at),
          seconds = greatest(visits.seconds, excluded.seconds),
          context = case when jsonb_typeof(excluded.context->'charter') = 'null' and jsonb_typeof(visits.context->'charter') <> 'null'
            then visits.context else excluded.context end
        returning id, events`;
      const room = EVENTS_PER_VISIT - v.events;
      if (events.length > 0 && room > 0) {
        await tx`with added as (
            insert into events (visit_id, n, at, name, value)
            select ${v.id}, (e->>'n')::int, now() - (e->>'ago')::float8 * interval '1 millisecond', e->>'name', e->>'value'
            from jsonb_array_elements(${JSON.stringify(events)}::jsonb) as x(e)
            where not exists (select 1 from events o where o.visit_id = ${v.id} and o.n = (e->>'n')::int)
            order by (e->>'n')::int limit ${room}
            on conflict (visit_id, n) do nothing
            returning 1
          )
          update visits set events = events + (select count(*) from added) where id = ${v.id}`;
      }
      return 'kept';
    });
  }

  /** Deletes visits, and so their events, older than KEEP_DAYS. Returns how many. */
  async cleanup(): Promise<number> {
    const rows = await this.sql`delete from visits where started_at < now() - ${KEEP_DAYS}::int * interval '1 day' returning id`;
    return rows.length;
  }

  /** False when the player no longer exists. */
  async feedback(player: number, kind: Kind, text: string, context: Record<string, unknown>): Promise<boolean> {
    const rows = await this.sql`insert into feedback (player_id, kind, text, context)
      select id, ${kind}, ${text}, ${context}::jsonb from players where id = ${player} returning id`;
    return rows.length === 1;
  }

  async inbox(): Promise<{ feedback: FeedbackRow[]; players: PlayerRow[]; visits: VisitRow[]; summary: Summary }> {
    const [feedback, players, visits, [week], furthest] = await Promise.all([
      this.sql`select f.id, f.kind, f.text, f.context, f.created_at, f.done_at, p.email
        from feedback f join players p on p.id = f.player_id order by f.id desc limit 1000`,
      this.sql`select p.id, p.email, p.news_at is not null as news, p.track, p.created_at, p.last_seen_at,
          (select count(*)::int from feedback f where f.player_id = p.id) as feedback,
          (select count(*)::int from visits v where v.player_id = p.id) as visits
        from players p order by p.id desc`,
      this.sql`select v.id, p.email, v.started_at, v.seen_at, v.seconds, v.context, v.seen_at > now() - interval '90 seconds' as live,
          v.events as count,
          coalesce((select json_agg(json_build_array(e.name, e.value, e.at) order by e.n)
            from (select name, value, at, n from events where visit_id = v.id order by n limit ${EVENTS_SHOWN}) e), '[]') as events
        from visits v join players p on p.id = v.player_id order by v.started_at desc, v.id desc limit ${VISITS_SHOWN}`,
      this.sql`select count(*)::int as visits, count(distinct player_id)::int as players,
          round(percentile_cont(0.5) within group (order by seconds))::int as median
        from visits where seen_at > now() - interval '7 days'`,
      // The furthest each of the week's players ever got, in all the history kept: winning is past the last charter.
      this.sql`with week as (select distinct player_id from visits where seen_at > now() - interval '7 days')
        select max(case when e.name = 'won' then ${CHARTERS + 1}::int else least(e.value::int, ${CHARTERS}::int) end) as best
        from week w join visits v on v.player_id = w.player_id join events e on e.visit_id = v.id
        where e.name in ('charter', 'won') group by w.player_id`,
    ]);
    const finished = Array.from({ length: CHARTERS + 1 }, (_, i) => furthest.filter((r: { best: number }) => r.best > i).length);
    return { feedback: [...feedback], players: [...players], visits: [...visits], summary: { ...week, finished } };
  }

  async done(id: number, done: boolean): Promise<void> {
    await this.sql`update feedback set done_at = case when ${done}::boolean then now() end where id = ${id}`;
  }

  async forget(player: number): Promise<void> {
    await this.sql`delete from players where id = ${player}`;
  }
}
