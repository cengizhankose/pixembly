import type { Database } from 'bun:sqlite';
import type {
  AckReply,
  BuyReply,
  Factory,
  FactorySort,
  ItemMeta,
  JoinReply,
  LikeReply,
  Listing,
  ListingReply,
  ListingStatus,
  Lot,
  LotKind,
  Mail,
  Mailbox,
  MailKind,
  Me,
  NewListing,
  RegisterReply,
  SnapshotReply,
  WorldPatent,
} from '../../web/src/online/types';
import { HttpError } from './http';

interface FactoryRow {
  id: number;
  name: string;
  patents: number;
  likes: number;
  snapshot_at: number | null;
  snapshot_bytes: number;
}
interface PatentRow {
  key: string;
  name: string;
  shape: number;
  c0: number;
  c1: number;
  c2: number;
  tier: number;
  value: number;
  registered_at: number;
  inventor_id: number;
  inventor_name: string;
}
interface ListingRow {
  id: number;
  seller_id: number;
  seller_name: string;
  kind: LotKind;
  status: ListingStatus;
  price: number;
  lot: string;
  sales: number;
  created_at: number;
}
interface MailRow {
  id: number;
  kind: MailKind;
  listing_id: number;
  money: number;
  deliver: string | null;
  about: string;
  counterparty: string | null;
  created_at: number;
  acked_at: number | null;
}

/** Search words for machine listings; display names come from the game itself. */
const KIND_WORDS = [
  '',
  'belt',
  'splitter',
  'tunnel',
  'sorter',
  'express belt',
  'extractor',
  'furnace',
  'press',
  'lathe',
  'loom',
  'assembler',
  'vat',
  'depot',
  'steam drive',
  'rail depot',
  'exhibition hall',
];

const FACTORY_COLS = 'f.id, f.name, f.patents, f.likes, f.snapshot_at, f.snapshot_bytes';
const PATENT_SELECT = `SELECT p.key, p.name, p.shape, p.c0, p.c1, p.c2, p.tier, p.value, p.registered_at,
  p.inventor_id, f.name AS inventor_name FROM patents p JOIN factories f ON f.id = p.inventor_id`;
const LISTING_SELECT = `SELECT l.id, l.seller_id, f.name AS seller_name, l.kind, l.status, l.price, l.lot, l.sales,
  l.created_at FROM listings l JOIN factories f ON f.id = l.seller_id`;
const MAIL_COLS = 'id, kind, listing_id, money, deliver, about, counterparty, created_at, acked_at';

function me(r: FactoryRow): Me {
  return { id: r.id, name: r.name, patents: r.patents, likes: r.likes, snapshotAt: r.snapshot_at };
}

function patent(r: PatentRow): WorldPatent {
  return {
    item: { key: r.key, name: r.name, shape: r.shape, colors: [r.c0, r.c1, r.c2], tier: r.tier, value: r.value },
    inventor: { id: r.inventor_id, name: r.inventor_name },
    registeredAt: r.registered_at,
  };
}

function listing(r: ListingRow, viewer: number | null, full: boolean): Listing {
  const lot = JSON.parse(r.lot) as Lot;
  return {
    id: r.id,
    status: r.status,
    price: r.price,
    seller: { id: r.seller_id, name: r.seller_name },
    lot: full || lot.kind === 'machine' ? lot : { ...lot, recipe: [] },
    sales: r.sales,
    createdAt: r.created_at,
    mine: r.seller_id === viewer,
  };
}

function mail(r: MailRow): Mail {
  return {
    id: r.id,
    kind: r.kind,
    listingId: r.listing_id,
    money: r.money,
    deliver: r.deliver === null ? null : (JSON.parse(r.deliver) as Lot),
    about: JSON.parse(r.about) as Lot,
    counterparty: r.counterparty,
    createdAt: r.created_at,
    ackedAt: r.acked_at,
  };
}

/** Every write that must happen once runs in an IMMEDIATE transaction guarded by a conditional update or a unique key. */
export class Store {
  constructor(
    private readonly db: Database,
    private readonly now: () => number,
  ) {}

  private immediate<T>(fn: () => T): T {
    return this.db.transaction(fn).immediate();
  }

  factoryByTokenHash(hash: string): number | null {
    const row = this.db.query<{ id: number }, [string]>('SELECT id FROM factories WHERE token_hash = ?').get(hash);
    return row?.id ?? null;
  }

  private factoryRow(id: number): FactoryRow {
    const row = this.db.query<FactoryRow, [number]>(`SELECT ${FACTORY_COLS} FROM factories f WHERE f.id = ?`).get(id);
    if (!row) throw new HttpError(404, 'No such factory');
    return row;
  }

  join(name: string, nameKey: string, token: string, tokenHash: string): JoinReply {
    try {
      const row = this.db
        .query<FactoryRow, [string, string, string, number]>(
          `INSERT INTO factories (name, name_key, token_hash, created_at) VALUES (?, ?, ?, ?)
           RETURNING id, name, patents, likes, snapshot_at, snapshot_bytes`,
        )
        .get(name, nameKey, tokenHash, this.now());
      if (!row) throw new Error('insert returned nothing');
      return { token, factory: me(row) };
    } catch (e) {
      if (e instanceof Error && 'code' in e && String(e.code).startsWith('SQLITE_CONSTRAINT')) {
        throw new HttpError(409, 'That factory name is taken');
      }
      throw e;
    }
  }

  me(id: number): Me {
    return me(this.factoryRow(id));
  }

  factories(viewer: number | null, sort: FactorySort, q: string | null, limit: number, offset: number): Factory[] {
    const order = sort === 'patents' ? 'f.patents DESC, f.snapshot_at DESC' : 'f.snapshot_at DESC';
    const where = q === null ? '' : 'AND instr(f.name_key, ?2) > 0';
    const rows = this.db
      .query<FactoryRow & { liked: number }, (string | number | null)[]>(
        `SELECT ${FACTORY_COLS},
           EXISTS (SELECT 1 FROM likes k WHERE k.factory_id = f.id AND k.visitor_id = ?1) AS liked
         FROM factories f WHERE f.snapshot_at IS NOT NULL ${where}
         ORDER BY ${order}, f.id DESC LIMIT ?3 OFFSET ?4`,
      )
      .all(viewer ?? 0, q ?? '', limit, offset);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      patents: r.patents,
      likes: r.likes,
      snapshotAt: r.snapshot_at,
      snapshotBytes: r.snapshot_bytes,
      liked: r.liked === 1,
      mine: r.id === viewer,
    }));
  }

  /** Returns seconds to wait when the last upload is younger than `everyMs`. */
  putSnapshot(id: number, bytes: Uint8Array, everyMs: number): SnapshotReply {
    return this.immediate(() => {
      const t = this.now();
      const last = this.factoryRow(id).snapshot_at;
      if (last !== null && t - last < everyMs) {
        const wait = Math.ceil((everyMs - (t - last)) / 1000);
        throw new HttpError(429, `You can upload again in ${wait} s`, { 'retry-after': String(wait) });
      }
      this.db
        .query('INSERT INTO snapshots (factory_id, bytes) VALUES (?, ?) ON CONFLICT(factory_id) DO UPDATE SET bytes = excluded.bytes')
        .run(id, bytes);
      this.db.query('UPDATE factories SET snapshot_at = ?, snapshot_bytes = ? WHERE id = ?').run(t, bytes.byteLength, id);
      return { snapshotAt: t, bytes: bytes.byteLength };
    });
  }

  snapshot(id: number): Uint8Array<ArrayBuffer> {
    const row = this.db
      .query<{ bytes: Uint8Array<ArrayBuffer> }, [number]>('SELECT bytes FROM snapshots WHERE factory_id = ?')
      .get(id);
    if (!row) throw new HttpError(404, 'This factory has not been shared yet');
    return row.bytes;
  }

  like(visitor: number, factory: number): LikeReply {
    if (visitor === factory) throw new HttpError(403, 'You cannot like your own factory');
    return this.immediate(() => {
      this.factoryRow(factory);
      const added = this.db
        .query('INSERT INTO likes (factory_id, visitor_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .run(factory, visitor, this.now()).changes;
      if (added === 1) this.db.query('UPDATE factories SET likes = likes + 1 WHERE id = ?').run(factory);
      return { likes: this.factoryRow(factory).likes, liked: true };
    });
  }

  private patentRow(key: string): PatentRow | null {
    return this.db.query<PatentRow, [string]>(`${PATENT_SELECT} WHERE p.key = ?`).get(key);
  }

  register(inventor: number, item: ItemMeta): RegisterReply {
    return this.immediate(() => {
      const inserted = this.db
        .query(
          `INSERT INTO patents (key, inventor_id, name, shape, c0, c1, c2, tier, value, registered_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING`,
        )
        .run(item.key, inventor, item.name, item.shape, item.colors[0], item.colors[1], item.colors[2], item.tier, item.value, this.now())
        .changes;
      if (inserted === 1) this.db.query('UPDATE factories SET patents = patents + 1 WHERE id = ?').run(inventor);
      const row = this.patentRow(item.key);
      if (!row) throw new Error('patent vanished inside its transaction');
      return { patent: patent(row), first: inserted === 1 };
    });
  }

  recentPatents(limit: number): WorldPatent[] {
    return this.db
      .query<PatentRow, [number]>(`${PATENT_SELECT} ORDER BY p.registered_at DESC, p.key LIMIT ?`)
      .all(limit)
      .map(patent);
  }

  patentsOf(inventor: number): WorldPatent[] {
    return this.db
      .query<PatentRow, [number]>(`${PATENT_SELECT} WHERE p.inventor_id = ? ORDER BY p.registered_at DESC LIMIT 500`)
      .all(inventor)
      .map(patent);
  }

  private listingRow(id: number): ListingRow {
    const row = this.db.query<ListingRow, [number]>(`${LISTING_SELECT} WHERE l.id = ?`).get(id);
    if (!row) throw new HttpError(404, 'No such listing');
    return row;
  }

  createListing(seller: number, input: NewListing): ListingReply {
    return this.immediate(() => {
      const earlier = this.db
        .query<{ id: number }, [number, string]>('SELECT id FROM listings WHERE seller_id = ? AND request_id = ?')
        .get(seller, input.requestId);
      if (earlier) return { listing: listing(this.listingRow(earlier.id), seller, true), repeat: true };

      let lot: Lot;
      let itemKey: string | null = null;
      let search: string;
      const asked = input.lot;
      if (asked.kind === 'license') {
        const row = this.patentRow(asked.key);
        if (!row || row.inventor_id !== seller) {
          throw new HttpError(403, 'Only the world inventor of this item can sell its license');
        }
        const open = this.db
          .query(`SELECT 1 FROM listings WHERE seller_id = ? AND item_key = ? AND kind = 'license' AND status = 'open'`)
          .get(seller, asked.key);
        if (open) throw new HttpError(409, 'This license is already on the market');
        lot = { kind: 'license', item: patent(row).item, recipe: asked.recipe };
        itemKey = asked.key;
        search = row.name.toLocaleLowerCase('en-US');
      } else if (asked.kind === 'goods') {
        // A world-registered item keeps its registered look, whatever the seller's client claims.
        const known = this.patentRow(asked.item.key);
        const item = known ? patent(known).item : asked.item;
        lot = { kind: 'goods', item, recipe: asked.recipe, amount: asked.amount };
        itemKey = item.key;
        search = item.name.toLocaleLowerCase('en-US');
      } else {
        lot = asked;
        search = KIND_WORDS[asked.machine] ?? '';
      }
      const row = this.db
        .query<{ id: number }, (string | number | null)[]>(
          `INSERT INTO listings (seller_id, request_id, kind, status, price, lot, item_key, search, created_at)
           VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(seller, input.requestId, lot.kind, input.price, JSON.stringify(lot), itemKey, search, this.now());
      if (!row) throw new Error('insert returned nothing');
      return { listing: listing(this.listingRow(row.id), seller, true), repeat: false };
    });
  }

  listings(viewer: number | null, kind: LotKind | null, q: string | null, limit: number, offset: number): Listing[] {
    const where = [
      "l.status = 'open'",
      kind === null ? '' : 'AND l.kind = ?1',
      q === null ? '' : 'AND (instr(l.search, ?2) > 0 OR instr(f.name_key, ?2) > 0)',
    ].join(' ');
    return this.db
      .query<ListingRow, (string | number)[]>(`${LISTING_SELECT} WHERE ${where} ORDER BY l.id DESC LIMIT ?3 OFFSET ?4`)
      .all(kind ?? '', q ?? '', limit, offset)
      .map((r) => listing(r, viewer, false));
  }

  /** One listing with its full recipe, so a buyer can check the item before paying. */
  listing(viewer: number | null, id: number): Listing {
    return listing(this.listingRow(id), viewer, true);
  }

  listingsOf(seller: number): Listing[] {
    return this.db
      .query<ListingRow, [number]>(`${LISTING_SELECT} WHERE l.seller_id = ? ORDER BY l.id DESC LIMIT 100`)
      .all(seller)
      .map((r) => listing(r, seller, false));
  }

  private addMail(owner: number, kind: MailKind, listingId: number, tradeId: number | null, money: number,
    deliver: Lot | null, about: Lot, counterparty: string | null): number {
    const row = this.db
      .query<{ id: number }, (string | number | null)[]>(
        `INSERT INTO mail (owner_id, kind, listing_id, trade_id, money, deliver, about, counterparty, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(owner, kind, listingId, tradeId, money, deliver === null ? null : JSON.stringify(deliver), JSON.stringify(about),
        counterparty, this.now());
    if (!row) throw new Error('insert returned nothing');
    return row.id;
  }

  private receiptOf(buyer: number, tradeId: number): Mail {
    const row = this.db
      .query<MailRow, [number, number]>(`SELECT ${MAIL_COLS} FROM mail WHERE owner_id = ? AND trade_id = ? AND kind = 'receipt'`)
      .get(buyer, tradeId);
    if (!row) throw new Error('trade without receipt');
    return mail(row);
  }

  buy(buyer: number, listingId: number): BuyReply {
    return this.immediate(() => {
      const row = this.listingRow(listingId);
      if (row.seller_id === buyer) throw new HttpError(403, 'You cannot buy your own listing');
      const earlier = this.db
        .query<{ id: number }, [number, number]>('SELECT id FROM trades WHERE listing_id = ? AND buyer_id = ?')
        .get(listingId, buyer);
      if (earlier) return { receipt: this.receiptOf(buyer, earlier.id), repeat: true };
      if (row.status !== 'open') throw new HttpError(409, row.status === 'sold' ? 'Already sold' : 'This listing was withdrawn');

      const t = this.now();
      if (row.kind === 'license') {
        this.db.query('UPDATE listings SET sales = sales + 1 WHERE id = ?').run(listingId);
      } else {
        const changed = this.db
          .query(`UPDATE listings SET status = 'sold', sales = 1, closed_at = ? WHERE id = ? AND status = 'open'`)
          .run(t, listingId).changes;
        if (changed !== 1) throw new HttpError(409, 'Already sold');
      }
      const trade = this.db
        .query<{ id: number }, [number, number, number, number]>(
          'INSERT INTO trades (listing_id, buyer_id, price, created_at) VALUES (?, ?, ?, ?) RETURNING id',
        )
        .get(listingId, buyer, row.price, t);
      if (!trade) throw new Error('insert returned nothing');
      const lot = JSON.parse(row.lot) as Lot;
      const buyerName = this.factoryRow(buyer).name;
      this.addMail(buyer, 'receipt', listingId, trade.id, -row.price, lot, lot, row.seller_name);
      this.addMail(row.seller_id, 'payment', listingId, trade.id, row.price, null, lot, buyerName);
      return { receipt: this.receiptOf(buyer, trade.id), repeat: false };
    });
  }

  cancel(seller: number, listingId: number): ListingReply {
    return this.immediate(() => {
      const row = this.listingRow(listingId);
      if (row.seller_id !== seller) throw new HttpError(403, 'Only the seller can withdraw a listing');
      if (row.status === 'cancelled') return { listing: listing(row, seller, false), repeat: true };
      if (row.status === 'sold') throw new HttpError(409, 'Already sold');
      const changed = this.db
        .query(`UPDATE listings SET status = 'cancelled', closed_at = ? WHERE id = ? AND status = 'open'`)
        .run(this.now(), listingId).changes;
      if (changed !== 1) throw new HttpError(409, 'Already sold');
      const lot = JSON.parse(row.lot) as Lot;
      // A license has no escrow; goods and crates come back through the mailbox like any other delivery.
      if (lot.kind !== 'license') this.addMail(seller, 'return', listingId, null, 0, lot, lot, null);
      return { listing: listing(this.listingRow(listingId), seller, false), repeat: false };
    });
  }

  mailbox(owner: number): Mailbox {
    const pending = this.db
      .query<MailRow, [number]>(`SELECT ${MAIL_COLS} FROM mail WHERE owner_id = ? AND acked_at IS NULL ORDER BY id LIMIT 200`)
      .all(owner);
    const recent = this.db
      .query<MailRow, [number]>(
        `SELECT ${MAIL_COLS} FROM mail WHERE owner_id = ? AND acked_at IS NOT NULL ORDER BY acked_at DESC, id DESC LIMIT 20`,
      )
      .all(owner);
    return { pending: pending.map(mail), recent: recent.map(mail) };
  }

  ack(owner: number, id: number): AckReply {
    return this.immediate(() => {
      const changed = this.db
        .query('UPDATE mail SET acked_at = ? WHERE id = ? AND owner_id = ? AND acked_at IS NULL')
        .run(this.now(), id, owner).changes;
      const row = this.db
        .query<MailRow, [number, number]>(`SELECT ${MAIL_COLS} FROM mail WHERE id = ? AND owner_id = ?`)
        .get(id, owner);
      if (!row) throw new HttpError(404, 'No such mail');
      return { mail: mail(row), first: changed === 1 };
    });
  }
}
