import { Database } from 'bun:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS factories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  patents INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  snapshot_at INTEGER,
  snapshot_bytes INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS factories_snapshot ON factories(snapshot_at);
CREATE INDEX IF NOT EXISTS factories_patents ON factories(patents);

CREATE TABLE IF NOT EXISTS snapshots (
  factory_id INTEGER PRIMARY KEY REFERENCES factories(id),
  bytes BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS likes (
  factory_id INTEGER NOT NULL REFERENCES factories(id),
  visitor_id INTEGER NOT NULL REFERENCES factories(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (factory_id, visitor_id)
);

CREATE TABLE IF NOT EXISTS patents (
  key TEXT PRIMARY KEY,
  inventor_id INTEGER NOT NULL REFERENCES factories(id),
  name TEXT NOT NULL,
  shape INTEGER NOT NULL,
  c0 INTEGER NOT NULL,
  c1 INTEGER NOT NULL,
  c2 INTEGER NOT NULL,
  tier INTEGER NOT NULL,
  value REAL NOT NULL,
  registered_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS patents_recent ON patents(registered_at);
CREATE INDEX IF NOT EXISTS patents_inventor ON patents(inventor_id);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES factories(id),
  request_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('license', 'goods', 'machine')),
  status TEXT NOT NULL CHECK (status IN ('open', 'sold', 'cancelled')),
  price INTEGER NOT NULL,
  lot TEXT NOT NULL,
  item_key TEXT,
  search TEXT NOT NULL,
  sales INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  UNIQUE (seller_id, request_id)
);
CREATE INDEX IF NOT EXISTS listings_open ON listings(status, id);
CREATE UNIQUE INDEX IF NOT EXISTS listings_one_license
  ON listings(seller_id, item_key) WHERE kind = 'license' AND status = 'open';

CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id),
  buyer_id INTEGER NOT NULL REFERENCES factories(id),
  price INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (listing_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS mail (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES factories(id),
  kind TEXT NOT NULL CHECK (kind IN ('receipt', 'payment', 'return')),
  listing_id INTEGER NOT NULL REFERENCES listings(id),
  trade_id INTEGER REFERENCES trades(id),
  money INTEGER NOT NULL,
  deliver TEXT,
  about TEXT NOT NULL,
  counterparty TEXT,
  created_at INTEGER NOT NULL,
  acked_at INTEGER
);
CREATE INDEX IF NOT EXISTS mail_owner ON mail(owner_id, acked_at, id);
`;

export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}
