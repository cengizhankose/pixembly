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
  created_at: string;
  last_seen_at: string;
  feedback: number;
}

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
  }

  /** Coming back never withdraws an earlier yes to news; that takes a request. */
  async join(email: string, news: boolean): Promise<number> {
    const [row] = await this.sql`insert into players (email, news_at) values (${email}, case when ${news}::boolean then now() end)
      on conflict (email) do update set last_seen_at = now(), news_at = coalesce(players.news_at, excluded.news_at)
      returning id`;
    return row.id;
  }

  async seen(id: number): Promise<string | null> {
    const [row] = await this.sql`update players set last_seen_at = now() where id = ${id} returning email`;
    return row?.email ?? null;
  }

  /** False when the player no longer exists. */
  async feedback(player: number, kind: Kind, text: string, context: Record<string, unknown>): Promise<boolean> {
    const rows = await this.sql`insert into feedback (player_id, kind, text, context)
      select id, ${kind}, ${text}, ${context}::jsonb from players where id = ${player} returning id`;
    return rows.length === 1;
  }

  async inbox(): Promise<{ feedback: FeedbackRow[]; players: PlayerRow[] }> {
    const [feedback, players] = await Promise.all([
      this.sql`select f.id, f.kind, f.text, f.context, f.created_at, f.done_at, p.email
        from feedback f join players p on p.id = f.player_id order by f.id desc limit 1000`,
      this.sql`select p.id, p.email, p.news_at is not null as news, p.created_at, p.last_seen_at, count(f.id)::int as feedback
        from players p left join feedback f on f.player_id = p.id group by p.id order by p.id desc`,
    ]);
    return { feedback: [...feedback], players: [...players] };
  }

  async done(id: number, done: boolean): Promise<void> {
    await this.sql`update feedback set done_at = case when ${done}::boolean then now() end where id = ${id}`;
  }

  async forget(player: number): Promise<void> {
    await this.sql`delete from players where id = ${player}`;
  }
}
