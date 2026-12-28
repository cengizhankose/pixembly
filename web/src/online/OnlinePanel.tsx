import { createContext, useCallback, useContext, useEffect, useRef, useState, type DependencyList, type ReactNode } from 'react';
import type { Core, ItemInfo, KindInfo } from '../core/core';
import { Kind, Query } from '../core/ids';
import { itemIcon, kindIcon } from '../render';
import { Glyph, Money, type GlyphName } from '../ui/common';
import { api, forget, identity, remember, type Identity, type Result } from './client';
import { UNLOCKED_BY, checkLot, claimAll, collect, flushPending, itemMeta, pendingCount, recipeOf, sell } from './ledger';
import type { Factory, FactorySort, Listing, Lot, LotKind, Mail, NewLot, OnlineHost, WorldPatent } from './types';
import { LIMITS } from './types';
import './online.css';

type Tone = 'ok' | 'error' | 'info';

interface Ctx {
  host: OnlineHost;
  who: Identity;
  notify(tone: Tone, text: string): void;
  signOut(): void;
  /** Bumped after anything that changes the mailbox. */
  mailRev: number;
  touchMail(): void;
}

const OnlineCtx = createContext<Ctx | null>(null);

function useOnline(): Ctx {
  const ctx = useContext(OnlineCtx);
  if (!ctx) throw new Error('OnlinePanel context missing');
  return ctx;
}

type Remote<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'offline'; message: string }
  | { state: 'error'; message: string };

/** Loads on mount and whenever `deps` change; a 401 drops the stored pass. */
function useRemote<T>(load: () => Promise<Result<T>>, deps: DependencyList, signOut?: () => void): [Remote<T>, () => void] {
  const [remote, setRemote] = useState<Remote<T>>({ state: 'loading' });
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let live = true;
    setRemote((r) => (r.state === 'ready' ? r : { state: 'loading' }));
    void load().then((r) => {
      if (!live) return;
      if (r.ok) setRemote({ state: 'ready', data: r.data });
      else if (r.offline) setRemote({ state: 'offline', message: r.message });
      else {
        if (r.status === 401) signOut?.();
        setRemote({ state: 'error', message: r.message });
      }
    });
    return () => {
      live = false;
    };
  }, [rev, ...deps]);
  return [remote, useCallback(() => setRev((n) => n + 1), [])];
}

/** The own factory, or a readable reason why trading is not possible right now. */
function ownCore(host: OnlineHost): Core | string {
  try {
    return host.core();
  } catch (e) {
    return e instanceof Error ? e.message : 'Open your own factory to trade';
  }
}

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

function bytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const KINDS = new Set<number>(Object.values(Kind));
function asKind(n: number): Kind | null {
  return KINDS.has(n) ? (n as Kind) : null;
}

function kindTable(host: OnlineHost): Map<number, KindInfo> {
  const core = ownCore(host);
  return new Map(typeof core === 'string' ? [] : core.query(Query.kinds).map((k) => [k.kind, k]));
}

function lotTitle(lot: Lot, kinds: Map<number, KindInfo>): string {
  if (lot.kind === 'license') return `License: ${lot.item.name}`;
  if (lot.kind === 'goods') return `${lot.amount} × ${lot.item.name}`;
  const name = kinds.get(lot.machine)?.name ?? `Machine ${lot.machine}`;
  return `${lot.amount} × ${name}, crated`;
}

function LotIcon({ lot, size = 28 }: { lot: Lot; size?: number }) {
  const kind = lot.kind === 'machine' ? asKind(lot.machine) : null;
  const src = lot.kind === 'machine' ? (kind === null ? null : kindIcon(kind)) : itemIcon(lot.item.shape, lot.item.colors);
  return (
    <span className={`ol-icon ol-icon-${lot.kind}`} style={{ width: size + 8, height: size + 8 }}>
      {src && <img className="pix" src={src} width={size} height={size} alt="" />}
    </span>
  );
}

function Pixel({ src, size = 28 }: { src: string; size?: number }) {
  return (
    <span className="ol-icon" style={{ width: size + 8, height: size + 8 }}>
      <img className="pix" src={src} width={size} height={size} alt="" />
    </span>
  );
}

/** Loading rows keep the panel's shape while the registry answers. */
function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="ol-list" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="ol-row ol-skeleton">
          <span className="ol-icon" />
          <span className="ol-skel-lines">
            <span />
            <span />
          </span>
        </li>
      ))}
    </ul>
  );
}

function State({ glyph, title, text, tone, action }: { glyph: GlyphName; title: string; text: ReactNode; tone?: 'error' | 'offline'; action?: ReactNode }) {
  return (
    <div className={`ol-state${tone ? ` ol-state-${tone}` : ''}`}>
      <span className="ol-state-badge">
        <Glyph name={glyph} size={21} />
      </span>
      <p className="ol-state-title">{title}</p>
      <p className="ol-state-text">{text}</p>
      {action}
    </div>
  );
}

/** Renders loading, offline and error for a remote; `children` only gets ready data. */
function Loaded<T>({ remote, retry, rows, children }: { remote: Remote<T>; retry: () => void; rows?: number; children: (data: T) => ReactNode }) {
  switch (remote.state) {
    case 'loading':
      return <Skeleton rows={rows} />;
    case 'offline':
      return (
        <State glyph="globe" tone="offline" title="Registry out of reach" text={`${remote.message}. Your factory keeps running.`}
          action={<button type="button" className="btn metal" onClick={retry}>Try again</button>} />
      );
    case 'error':
      return (
        <State glyph="help" tone="error" title="That did not work" text={remote.message}
          action={<button type="button" className="btn metal" onClick={retry}>Try again</button>} />
      );
    case 'ready':
      return <>{children(remote.data)}</>;
  }
}

/** A button that asks once more before it spends money or withdraws a listing. */
function ConfirmButton({ label, confirm, tone = 'orange', disabled, onConfirm }: {
  label: string;
  confirm: string;
  tone?: 'orange' | 'blue' | 'metal';
  disabled?: boolean;
  onConfirm: () => Promise<void>;
}) {
  const [step, setStep] = useState<'idle' | 'ask' | 'busy'>('idle');
  useEffect(() => {
    if (step !== 'ask') return;
    const t = setTimeout(() => setStep('idle'), 4000);
    return () => clearTimeout(t);
  }, [step]);
  return (
    <button
      type="button"
      className={`btn ${step === 'ask' ? 'orange' : tone}`}
      disabled={disabled || step === 'busy'}
      aria-live="polite"
      onClick={() => {
        if (step === 'idle') return setStep('ask');
        setStep('busy');
        void onConfirm().finally(() => setStep('idle'));
      }}
    >
      {step === 'busy' ? 'Working…' : step === 'ask' ? confirm : label}
    </button>
  );
}

// ── Factories ──────────────────────────────────────────────────────────

function Factories() {
  const { host, who, notify, signOut } = useOnline();
  const [sort, setSort] = useState<FactorySort>('newest');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [remote, reload] = useRemote(() => api.factories(sort, q), [sort, q], signOut);
  const [me, reloadMe] = useRemote(() => api.me(), [], signOut);
  const [liked, setLiked] = useState<Map<number, number>>(new Map());
  const [busy, setBusy] = useState(false);

  const share = async () => {
    const core = ownCore(host);
    if (typeof core === 'string') return notify('error', core);
    const save = core.save();
    if (save.byteLength > LIMITS.snapshotBytes) return notify('error', `Your save is ${bytes(save.byteLength)}; the registry takes up to 2 MB`);
    setBusy(true);
    const r = await api.upload(save);
    setBusy(false);
    if (r.ok) {
      notify('ok', 'Your factory is open for visitors');
      reload();
      reloadMe();
    } else notify(r.offline ? 'info' : 'error', r.message);
  };

  const visit = async (f: Factory) => {
    setBusy(true);
    const r = await api.download(f.id);
    setBusy(false);
    if (r.ok) host.visit(r.data, f.name);
    else notify(r.offline ? 'info' : 'error', r.message);
  };

  const like = async (f: Factory) => {
    const r = await api.like(f.id);
    if (r.ok) setLiked((m) => new Map(m).set(f.id, r.data.likes));
    else notify(r.offline ? 'info' : 'error', r.message);
  };

  const sharedAt = me.state === 'ready' ? me.data.snapshotAt : null;
  return (
    <div className="ol-tab">
      <div className="ol-share panel">
        <div>
          <p className="ol-strong">{who.name}</p>
          <p className="ol-muted">{sharedAt === null ? 'Not shared yet. Others cannot visit until you share.' : `Shared ${ago(sharedAt)}`}</p>
        </div>
        <button type="button" className="btn blue" disabled={busy} onClick={() => void share()}>
          {sharedAt === null ? 'Share my factory' : 'Share again'}
        </button>
      </div>
      <div className="ol-toolbar">
        <label className="ol-search">
          <Glyph name="search" size={12} />
          <input type="search" value={search} maxLength={48} placeholder="Find a factory" aria-label="Find a factory" onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="ol-seg" role="group" aria-label="Order">
          {(['newest', 'patents'] as const).map((s) => (
            <button key={s} type="button" className={`ol-seg-btn${sort === s ? ' on' : ''}`} aria-pressed={sort === s} onClick={() => setSort(s)}>
              {s === 'newest' ? 'Newest' : 'Most patents'}
            </button>
          ))}
        </div>
      </div>
      <Loaded remote={remote} retry={reload} rows={4}>
        {(list) =>
          list.length === 0 ? (
            <State glyph="box" title={q ? 'No factory by that name' : 'No factories shared yet'}
              text={q ? 'Try a shorter search.' : 'Share yours and be the first one people visit.'} />
          ) : (
            <ul className="ol-list">
              {list.map((f) => {
                const likes = liked.get(f.id) ?? f.likes;
                const didLike = f.liked || liked.has(f.id);
                return (
                  <li key={f.id} className={`ol-row${f.mine ? ' ol-mine' : ''}`}>
                    <span className="ol-crest" aria-hidden="true" style={{ backgroundColor: `hsl(${(f.id * 47) % 360} 45% 38%)` }}>
                      {f.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="ol-main">
                      <span className="ol-strong">{f.name}{f.mine && <span className="ol-tag">You</span>}</span>
                      <span className="ol-muted">
                        <Glyph name="stamp" size={10} /> {f.patents} world patents · <Glyph name="star" size={10} /> {likes} {likes === 1 ? 'like' : 'likes'}
                        {f.snapshotAt !== null && ` · shared ${ago(f.snapshotAt)}`}
                      </span>
                    </span>
                    <span className="ol-actions">
                      {!f.mine && (
                        <button type="button" className="btn metal" disabled={didLike} aria-label={didLike ? `You like ${f.name}` : `Like ${f.name}`} onClick={() => void like(f)}>
                          <Glyph name="star" size={12} /> {didLike ? 'Liked' : 'Like'}
                        </button>
                      )}
                      <button type="button" className="btn blue" disabled={busy} onClick={() => void visit(f)}>Visit</button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

// ── World patents ──────────────────────────────────────────────────────

function PatentRow({ p, mine }: { p: WorldPatent; mine: boolean }) {
  return (
    <li className={`ol-row${mine ? ' ol-mine' : ''}`}>
      <Pixel src={itemIcon(p.item.shape, p.item.colors)} />
      <span className="ol-main">
        <span className="ol-strong">{p.item.name}</span>
        <span className="ol-muted">
          {mine ? 'Your world first' : `First made by ${p.inventor.name}`} · tier {p.item.tier} · {ago(p.registeredAt)}
        </span>
      </span>
      <span className="ol-num">
        <Money value={p.item.value} label="Value" />
      </span>
    </li>
  );
}

function Patents() {
  const { host, who, signOut } = useOnline();
  const [claiming, setClaiming] = useState(true);
  const [feed, reloadFeed] = useRemote(() => api.recentPatents(), []);
  const [mine, reloadMine] = useRemote(() => api.myPatents(), [], signOut);

  const claim = useCallback(async () => {
    setClaiming(true);
    await claimAll(host).catch(() => undefined);
    setClaiming(false);
    reloadFeed();
    reloadMine();
  }, [host, reloadFeed, reloadMine]);
  useEffect(() => {
    void claim();
  }, [claim]);

  return (
    <div className="ol-tab">
      <div className="ol-section-head">
        <h3 className="panel-title">Your world firsts</h3>
        <button type="button" className="btn metal" disabled={claiming} onClick={() => void claim()}>
          {claiming ? 'Checking…' : 'Check my patents'}
        </button>
      </div>
      <Loaded remote={mine} retry={reloadMine} rows={2}>
        {(list) =>
          list.length === 0 ? (
            <State glyph="stamp" title="No world firsts yet"
              text="Patent an invention in your factory. If nobody anywhere registered it before you, it is yours here." />
          ) : (
            <ul className="ol-list">{list.map((p) => <PatentRow key={p.item.key} p={p} mine />)}</ul>
          )
        }
      </Loaded>
      <h3 className="panel-title">Recent world firsts</h3>
      <Loaded remote={feed} retry={reloadFeed} rows={4}>
        {(list) =>
          list.length === 0 ? (
            <State glyph="scroll" title="The patent office is quiet" text="Nobody has registered a world first yet." />
          ) : (
            <ul className="ol-list">{list.map((p) => <PatentRow key={p.item.key} p={p} mine={p.inventor.id === who.id} />)}</ul>
          )
        }
      </Loaded>
    </div>
  );
}

// ── Market ─────────────────────────────────────────────────────────────

function lockNote(lot: Lot, kinds: Map<number, KindInfo>): string | null {
  if (lot.kind !== 'machine') return null;
  const info = kinds.get(lot.machine);
  const kind = asKind(lot.machine);
  const charter = kind === null ? undefined : UNLOCKED_BY[kind];
  return info && !info.unlocked && charter !== undefined ? `Unlocks at charter ${charter}` : null;
}

function Browse() {
  const { host, notify, signOut, touchMail } = useOnline();
  const [kind, setKind] = useState<LotKind | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [remote, reload] = useRemote(() => api.listings(kind, q), [kind, q], signOut);
  const kinds = kindTable(host);
  const core = ownCore(host);
  const money = typeof core === 'string' ? 0 : core.hud().money;

  const buy = async (l: Listing) => {
    const own = ownCore(host);
    if (typeof own === 'string') return notify('error', own);
    if (own.hud().money < l.price) return notify('error', 'Not enough money for that');
    const detail = await api.listing(l.id);
    if (!detail.ok) return notify(detail.offline ? 'info' : 'error', detail.message);
    const problem = checkLot(own, detail.data.lot);
    if (problem !== null) return notify('error', problem);
    const r = await api.buy(l.id);
    if (!r.ok) {
      reload();
      return notify(r.offline ? 'info' : 'error', r.message);
    }
    const c = await collect(host, r.data.receipt);
    touchMail();
    reload();
    notify(c.ok ? 'ok' : 'info', c.ok ? `Bought ${lotTitle(l.lot, kinds)}` : `Bought. It waits in the Mailbox: ${c.message}`);
  };

  const filters: [LotKind | null, string][] = [[null, 'All'], ['license', 'Licenses'], ['goods', 'Goods'], ['machine', 'Machines']];
  return (
    <>
      <div className="ol-toolbar">
        <label className="ol-search">
          <Glyph name="search" size={12} />
          <input type="search" value={search} maxLength={48} placeholder="Item, machine or seller" aria-label="Search the market" onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="ol-seg" role="group" aria-label="Kind">
          {filters.map(([k, label]) => (
            <button key={label} type="button" className={`ol-seg-btn${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Loaded remote={remote} retry={reload} rows={4}>
        {(list) =>
          list.length === 0 ? (
            <State glyph="crate" title={q || kind ? 'Nothing matches' : 'The market is empty'}
              text={q || kind ? 'Try another search or kind.' : 'List a license, goods or a crated machine under Sell.'} />
          ) : (
            <ul className="ol-list">
              {list.map((l) => {
                const lock = lockNote(l.lot, kinds);
                return (
                  <li key={l.id} className={`ol-row${l.mine ? ' ol-mine' : ''}`}>
                    <LotIcon lot={l.lot} />
                    <span className="ol-main">
                      <span className="ol-strong">{lotTitle(l.lot, kinds)}</span>
                      <span className="ol-muted">
                        {l.mine ? 'Your listing' : `from ${l.seller.name}`}
                        {l.lot.kind === 'license' && l.sales > 0 && ` · ${l.sales} sold`} · {ago(l.createdAt)}
                      </span>
                      {lock && <span className="ol-lock"><Glyph name="lock" size={10} /> {lock}; you can still buy it</span>}
                    </span>
                    <span className="ol-actions">
                      <Money value={l.price} label="Price" />
                      {!l.mine && (
                        <ConfirmButton label="Buy" confirm="Pay now?" disabled={money < l.price || typeof core === 'string'} onConfirm={() => buy(l)} />
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

type SellKind = 'license' | 'goods' | 'machine';

function Sell({ onListed }: { onListed: () => void }) {
  const { host, notify, signOut } = useOnline();
  const [what, setWhat] = useState<SellKind>('goods');
  const [choice, setChoice] = useState('');
  const [amount, setAmount] = useState(1);
  const [price, setPrice] = useState(100);
  const [busy, setBusy] = useState(false);
  const [patents] = useRemote(() => (what === 'license' ? api.myPatents() : Promise.resolve<Result<WorldPatent[]>>({ ok: true, data: [] })), [what], signOut);
  const core = ownCore(host);
  if (typeof core === 'string') return <State glyph="lock" title="Trading needs your factory" text={core} />;

  const warehouse = core
    .query(Query.warehouse)
    .filter((w) => w.n > 0)
    .map((w) => ({ info: core.query(Query.item, w.item), n: w.n }));
  const crated = core.query(Query.kinds).filter((k) => k.crated > 0);
  const own = new Map<string, ItemInfo>();
  for (const i of core.query(Query.inventions)) {
    const info = core.query(Query.item, i);
    own.set(info.key.toLowerCase(), info);
  }
  const licensable = patents.state === 'ready' ? patents.data.filter((p) => own.has(p.item.key)) : [];

  const goods = warehouse.find((w) => String(w.info.i) === choice);
  const machine = crated.find((k) => String(k.kind) === choice);
  const license = licensable.find((p) => p.item.key === choice);
  const max = what === 'goods' ? Math.min(goods?.n ?? 1, LIMITS.maxGoods) : what === 'machine' ? Math.min(machine?.crated ?? 1, LIMITS.maxMachines) : 1;

  const pick = (value: string) => {
    setChoice(value);
    setAmount(1);
    const g = warehouse.find((w) => String(w.info.i) === value);
    const m = crated.find((k) => String(k.kind) === value);
    const p = licensable.find((x) => x.item.key === value);
    const suggested = g ? g.info.price : m ? m.cost : p ? p.item.value * 25 : 100;
    setPrice(Math.max(1, Math.round(suggested)));
  };

  const submit = async () => {
    let lot: NewLot;
    let item: number | null = null;
    if (what === 'goods' && goods) {
      const recipe = recipeOf(core, goods.info.i);
      if (recipe === null) return notify('error', `${goods.info.name} has no recipe others could follow, so it cannot be sold`);
      lot = { kind: 'goods', item: itemMeta(goods.info), recipe, amount };
      item = goods.info.i;
    } else if (what === 'machine' && machine) {
      lot = { kind: 'machine', machine: machine.kind, amount };
    } else if (what === 'license' && license) {
      const info = own.get(license.item.key);
      const recipe = info ? recipeOf(core, info.i) : null;
      if (recipe === null || recipe.length === 0) return notify('error', 'This invention has no recipe to license');
      lot = { kind: 'license', key: license.item.key, recipe };
    } else return notify('error', 'Pick something to sell first');
    setBusy(true);
    const r = await sell(host, price, lot, item);
    setBusy(false);
    if (r.ok) {
      notify('ok', 'Listed on the market');
      setChoice('');
      onListed();
    } else notify(r.waiting ? 'info' : 'error', r.waiting ? `${r.message}. The listing is kept and sent when the registry is back.` : r.message);
  };

  const options: [SellKind, string, GlyphName][] = [['goods', 'Goods', 'box'], ['machine', 'Machine', 'crate'], ['license', 'License', 'stamp']];
  const empty =
    what === 'goods' && warehouse.length === 0 ? 'Your warehouse is empty. Depots sell at once; tick Keep on an item in the Notebook to store up to 200 of it for trades.'
    : what === 'machine' && crated.length === 0 ? 'No crated machines. Pack a building into a crate in your factory, then sell the crate here.'
    : what === 'license' && patents.state === 'ready' && licensable.length === 0 ? 'Only world firsts can be licensed. Check World patents for yours.'
    : null;

  return (
    <form className="ol-sell" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="ol-pick" role="radiogroup" aria-label="What to sell">
        {options.map(([k, label, glyph]) => (
          <button key={k} type="button" role="radio" aria-checked={what === k} className={`ol-pick-btn${what === k ? ' on' : ''}`}
            onClick={() => { setWhat(k); setChoice(''); }}>
            <Glyph name={glyph} size={16} />
            {label}
          </button>
        ))}
      </div>
      {what === 'license' && patents.state === 'loading' ? (
        <Skeleton rows={1} />
      ) : what === 'license' && (patents.state === 'offline' || patents.state === 'error') ? (
        <State glyph="globe" tone="offline" title="Cannot load your world firsts" text={patents.message} />
      ) : empty !== null ? (
        <State glyph={what === 'license' ? 'stamp' : what === 'machine' ? 'crate' : 'box'} title="Nothing to sell yet" text={empty} />
      ) : (
        <>
          <label className="ol-field">
            <span>{what === 'goods' ? 'Item' : what === 'machine' ? 'Machine' : 'Invention'}</span>
            <select value={choice} onChange={(e) => pick(e.target.value)}>
              <option value="">Choose…</option>
              {what === 'goods' && warehouse.map((w) => <option key={w.info.i} value={String(w.info.i)}>{w.info.name} ({w.n} in stock)</option>)}
              {what === 'machine' && crated.map((k) => <option key={k.kind} value={String(k.kind)}>{k.name} ({k.crated} crated)</option>)}
              {what === 'license' && licensable.map((p) => <option key={p.item.key} value={p.item.key}>{p.item.name}</option>)}
            </select>
          </label>
          {what !== 'license' && (
            <label className="ol-field">
              <span>Amount</span>
              <input type="number" min={1} max={max} step={1} value={amount} disabled={!choice}
                onChange={(e) => setAmount(Math.max(1, Math.min(max, Math.floor(Number(e.target.value) || 1))))} />
            </label>
          )}
          <label className="ol-field">
            <span>{what === 'license' ? 'Price per license' : 'Price for the lot'}</span>
            <input type="number" min={1} max={LIMITS.maxPrice} step={1} value={price} disabled={!choice}
              onChange={(e) => setPrice(Math.max(1, Math.min(LIMITS.maxPrice, Math.floor(Number(e.target.value) || 1))))} />
          </label>
          <p className="ol-muted ol-hint">
            {what === 'license'
              ? 'A license sells to many buyers, once each. It stays listed until you withdraw it.'
              : 'The lot leaves your factory now and comes back through the Mailbox if you withdraw it.'}
          </p>
          <button type="submit" className="btn orange" disabled={busy || !choice}>{busy ? 'Listing…' : 'List for sale'}</button>
        </>
      )}
    </form>
  );
}

function MyListings() {
  const { host, notify, signOut, touchMail } = useOnline();
  const [remote, reload] = useRemote(() => api.myListings(), [], signOut);
  const [waiting, setWaiting] = useState(pendingCount);
  const kinds = kindTable(host);

  const retry = async () => {
    setWaiting(await flushPending(host).catch(() => pendingCount()));
    reload();
  };

  const cancel = async (l: Listing) => {
    const r = await api.cancel(l.id);
    if (!r.ok) return notify(r.offline ? 'info' : 'error', r.message);
    reload();
    touchMail();
    if (l.lot.kind === 'license') return notify('ok', 'License withdrawn');
    const box = await api.mailbox();
    const back = box.ok ? box.data.pending.find((m) => m.listingId === l.id && m.kind === 'return') : undefined;
    const c = back ? await collect(host, back) : null;
    touchMail();
    notify(c?.ok ? 'ok' : 'info', c?.ok ? 'Withdrawn and back in your factory' : 'Withdrawn. Collect it in the Mailbox.');
  };

  const status: Record<Listing['status'], string> = { open: 'On sale', sold: 'Sold', cancelled: 'Withdrawn' };
  return (
    <>
      {waiting > 0 && (
        <div className="ol-banner">
          <span>{waiting === 1 ? 'One listing is' : `${waiting} listings are`} waiting for the registry.</span>
          <button type="button" className="btn metal" onClick={() => void retry()}>Send now</button>
        </div>
      )}
      <Loaded remote={remote} retry={reload} rows={3}>
        {(list) =>
          list.length === 0 ? (
            <State glyph="scroll" title="You have not listed anything" text="Use Sell to put goods, crated machines or licenses on the market." />
          ) : (
            <ul className="ol-list">
              {list.map((l) => (
                <li key={l.id} className={`ol-row${l.status === 'open' ? '' : ' ol-closed'}`}>
                  <LotIcon lot={l.lot} />
                  <span className="ol-main">
                    <span className="ol-strong">{lotTitle(l.lot, kinds)}</span>
                    <span className="ol-muted">
                      <span className={`ol-status ol-status-${l.status}`}>{status[l.status]}</span>
                      {l.lot.kind === 'license' && ` · ${l.sales} sold`} · {ago(l.createdAt)}
                    </span>
                  </span>
                  <span className="ol-actions">
                    <Money value={l.price} label="Price" />
                    {l.status === 'open' && <ConfirmButton label="Withdraw" confirm="Withdraw?" tone="metal" onConfirm={() => cancel(l)} />}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function Market() {
  const [view, setView] = useState<'browse' | 'sell' | 'mine'>('browse');
  const views = [['browse', 'Browse'], ['sell', 'Sell'], ['mine', 'My listings']] as const;
  return (
    <div className="ol-tab">
      <div className="ol-seg ol-subtabs" role="tablist" aria-label="Market">
        {views.map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={`ol-seg-btn${view === v ? ' on' : ''}`} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
      </div>
      {view === 'browse' && <Browse />}
      {view === 'sell' && <Sell onListed={() => setView('mine')} />}
      {view === 'mine' && <MyListings />}
    </div>
  );
}

// ── Mailbox ────────────────────────────────────────────────────────────

function MailRow({ mail, kinds, onCollect }: { mail: Mail; kinds: Map<number, KindInfo>; onCollect?: () => Promise<void> }) {
  const title = lotTitle(mail.about, kinds);
  const text =
    mail.kind === 'receipt' ? `Bought from ${mail.counterparty ?? 'a factory'}`
    : mail.kind === 'payment' ? `Sold to ${mail.counterparty ?? 'a factory'}`
    : 'Withdrawn from the market';
  return (
    <li className={`ol-row${onCollect ? '' : ' ol-closed'}`}>
      <LotIcon lot={mail.about} />
      <span className="ol-main">
        <span className="ol-strong">{title}</span>
        <span className="ol-muted">{text} · {ago(mail.ackedAt ?? mail.createdAt)}</span>
      </span>
      <span className="ol-actions">
        {mail.money !== 0 && (
          <span className={mail.money > 0 ? 'ol-plus' : 'ol-minus'}>
            {mail.money > 0 ? '+' : '−'}
            <Money value={Math.abs(mail.money)} label={mail.money > 0 ? 'Income' : 'Cost'} />
          </span>
        )}
        {onCollect && <ConfirmButton label="Collect" confirm="Collect now?" tone="blue" onConfirm={onCollect} />}
      </span>
    </li>
  );
}

function Mailbox() {
  const { host, notify, signOut, mailRev, touchMail } = useOnline();
  const [remote, reload] = useRemote(() => api.mailbox(), [mailRev], signOut);
  const [busy, setBusy] = useState(false);
  const kinds = kindTable(host);

  const take = async (mails: Mail[]) => {
    setBusy(true);
    let failed: string | null = null;
    for (const m of mails) {
      const r = await collect(host, m);
      if (!r.ok) {
        failed = r.message;
        break;
      }
    }
    setBusy(false);
    touchMail();
    notify(failed === null ? 'ok' : 'error', failed ?? (mails.length === 1 ? 'Collected' : `Collected ${mails.length} deliveries`));
  };

  return (
    <div className="ol-tab">
      <Loaded remote={remote} retry={reload} rows={3}>
        {({ pending, recent }) => (
          <>
            <div className="ol-section-head">
              <h3 className="panel-title">Waiting for you</h3>
              {pending.length > 1 && (
                <button type="button" className="btn blue" disabled={busy} onClick={() => void take(pending)}>Collect all</button>
              )}
            </div>
            {pending.length === 0 ? (
              <State glyph="mail" title="Nothing waiting" text="Payments for your sales and the things you buy arrive here." />
            ) : (
              <ul className="ol-list">
                {pending.map((m) => <MailRow key={m.id} mail={m} kinds={kinds} onCollect={() => take([m])} />)}
              </ul>
            )}
            {recent.length > 0 && (
              <>
                <h3 className="panel-title">Collected</h3>
                <ul className="ol-list">{recent.map((m) => <MailRow key={m.id} mail={m} kinds={kinds} />)}</ul>
              </>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

// ── Shell ──────────────────────────────────────────────────────────────

function Join({ onJoined }: { onJoined: (who: Identity) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await api.join(name);
    setBusy(false);
    if (r.ok) onJoined(remember(r.data));
    else setError(r.message);
  };
  return (
    <form className="ol-join panel" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <span className="ol-state-badge"><Glyph name="globe" size={21} /></span>
      <h3 className="panel-title">Join the registry</h3>
      <p className="ol-muted">
        Register world firsts, let others visit your factory and trade on the market. Your pass is kept in this browser only.
      </p>
      <label className="ol-field">
        <span>Factory name</span>
        <input value={name} minLength={LIMITS.nameMin} maxLength={LIMITS.nameMax} required autoComplete="off" placeholder="Ironbridge Works"
          aria-invalid={error !== null} aria-describedby="ol-join-rule" onChange={(e) => setName(e.target.value)} />
      </label>
      <p id="ol-join-rule" className={error ? 'ol-error' : 'ol-muted ol-hint'} role={error ? 'alert' : undefined}>
        {error ?? `${LIMITS.nameMin} to ${LIMITS.nameMax} letters, digits, spaces and ' & . -`}
      </p>
      <button type="submit" className="btn orange" disabled={busy || name.trim().length < LIMITS.nameMin}>{busy ? 'Joining…' : 'Join'}</button>
    </form>
  );
}

type Tab = 'factories' | 'patents' | 'market' | 'mail';
const TABS: [Tab, string, GlyphName][] = [
  ['factories', 'Factories', 'gear'],
  ['patents', 'World patents', 'stamp'],
  ['market', 'Market', 'crate'],
  ['mail', 'Mailbox', 'mail'],
];

export function OnlinePanel({ session }: { session: OnlineHost }) {
  const [health, setHealth] = useState<'checking' | 'online' | 'offline'>('checking');
  const [offlineText, setOfflineText] = useState('');
  const [who, setWho] = useState<Identity | null>(identity);
  const [tab, setTab] = useState<Tab>('factories');
  const [notice, setNotice] = useState<{ tone: Tone; text: string; id: number } | null>(null);
  const [mailRev, setMailRev] = useState(0);
  const [mailCount, setMailCount] = useState(0);
  const noticeId = useRef(0);

  const check = useCallback(async () => {
    setHealth('checking');
    const r = await api.health();
    setHealth(r.ok ? 'online' : 'offline');
    if (!r.ok) setOfflineText(r.message);
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    if (health !== 'offline') return;
    const t = setInterval(() => void check(), 15_000);
    return () => clearInterval(t);
  }, [health, check]);

  const notify = useCallback((tone: Tone, text: string) => setNotice({ tone, text, id: ++noticeId.current }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice((n) => (n?.id === notice.id ? null : n)), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const signOut = useCallback(() => {
    forget();
    setWho(null);
  }, []);
  const touchMail = useCallback(() => setMailRev((n) => n + 1), []);

  // Retry listings whose answer was lost, and keep the mailbox badge fresh.
  useEffect(() => {
    if (health !== 'online' || !who) return;
    void flushPending(session).catch(() => 0);
    let live = true;
    const count = () =>
      void api.mailbox().then((r) => {
        if (live && r.ok) setMailCount(r.data.pending.length);
      });
    count();
    const t = setInterval(count, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [health, who, mailRev, session]);

  let body: ReactNode;
  if (health === 'checking' && who === null) body = <Skeleton rows={3} />;
  else if (health === 'offline') {
    body = (
      <State glyph="globe" tone="offline" title="Playing offline"
        text={import.meta.env.DEV
          ? <>{offlineText}. The whole game works without it. To use it, run <code>bun run start</code> in <code>server/</code>.</>
          : 'Visits and trade need the online registry, which cannot be reached. Your own factory is fine.'}
        action={<button type="button" className="btn metal" onClick={() => void check()}>Try again</button>} />
    );
  } else if (who === null) {
    body = <Join onJoined={(w) => { setWho(w); notify('ok', `Welcome, ${w.name}`); }} />;
  } else {
    body = (
      <OnlineCtx.Provider value={{ host: session, who, notify, signOut, mailRev, touchMail }}>
        <div className="ol-tabs" role="tablist" aria-label="Registry">
          {TABS.map(([t, label, glyph]) => (
            <button key={t} type="button" role="tab" id={`ol-tab-${t}`} aria-selected={tab === t} aria-controls="ol-tabpanel"
              className={`ol-tab-btn${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
              <Glyph name={glyph} size={12} />
              <span>{label}</span>
              {t === 'mail' && mailCount > 0 && <span className="ol-badge" aria-label={`${mailCount} waiting`}>{mailCount}</span>}
            </button>
          ))}
        </div>
        <div id="ol-tabpanel" role="tabpanel" aria-labelledby={`ol-tab-${tab}`}>
          {tab === 'factories' && <Factories />}
          {tab === 'patents' && <Patents />}
          {tab === 'market' && <Market />}
          {tab === 'mail' && <Mailbox />}
        </div>
      </OnlineCtx.Provider>
    );
  }

  return (
    <div className="ol">
      <div className="ol-status-line">
        <span className={`ol-dot ol-dot-${health}`} aria-hidden="true" />
        <span className="ol-muted">
          {health === 'checking' ? 'Looking for the registry…' : health === 'offline' ? 'Offline' : who ? `Online as ${who.name}` : 'Online'}
        </span>
      </div>
      {body}
      <div className="ol-notice-slot" aria-live="polite">
        {notice && <p key={notice.id} className={`ol-notice ol-notice-${notice.tone}`}>{notice.text}</p>}
      </div>
    </div>
  );
}
