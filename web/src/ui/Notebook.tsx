import { useMemo, useState } from 'react';
import type { ItemInfo } from '../core/core';
import { Kind, NONE } from '../core/ids';
import { short } from '../game/format';
import { session } from '../game/session';
import { KIND_NAME, UNLOCKED_BY } from '../game/slots';
import { useGame } from '../game/store';
import { Drawer, Empty, Glyph, ItemIcon, KindIcon, Money } from './common';

const ONE_INPUT = [Kind.furnace, Kind.press, Kind.lathe, Kind.loom] as const;
const TWO_INPUT = [Kind.assembler, Kind.vat] as const;
const RAW = [0, 1, 2, 3, 4, 5, 6, 7];

function hasInput(i: ItemInfo, x: number): boolean {
  return i.a === x || (i.b !== NONE && i.b === x);
}

function Tree({ i, seen }: { i: number; seen: ReadonlySet<number> }) {
  const info = session.item(i);
  if (!info) return null;
  const loop = seen.has(i);
  const next = new Set(seen).add(i);
  const inputs = info.raw || loop ? [] : [info.a, info.b].filter((x) => x !== NONE && x >= 0);
  return (
    <li>
      <span className="tree-node">
        <ItemIcon item={info} size={18} />
        <span>{info.name}</span>
        {!info.raw && <span className="muted small">· {KIND_NAME[info.machine as Kind] ?? 'Machine'}</span>}
        {info.raw && <span className="muted small">· raw</span>}
      </span>
      {inputs.length > 0 && (
        <ul>
          {inputs.map((x, n) => (
            <Tree key={n} i={x} seen={next} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Own row so the switch follows the store at 10 Hz without re-rendering the whole list. */
function KeepSwitch({ i }: { i: number }) {
  useGame((s) => s.rev);
  const visiting = useGame((s) => s.visiting);
  const info = session.item(i);
  if (!info || visiting) return null;
  return (
    <label className="nb-keep">
      <span className="toggle">
        <input type="checkbox" checked={info.keep} onChange={(e) => session.keep(i, e.target.checked)} />
        <span aria-hidden="true" />
      </span>
      <span>
        <span className="nb-keep-title">Keep</span>
        <span className="muted small">Depots store up to 200 instead of selling, for trades, contracts and buildings.</span>
      </span>
    </label>
  );
}

export function Notebook() {
  const slowRev = useGame((s) => s.slowRev);
  const kinds = useGame((s) => s.kinds);
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const known = useMemo(() => {
    const ids = [...new Set([...RAW, ...session.inventionList()])];
    return ids.map((i) => session.item(i)).filter((x): x is ItemInfo => x !== null);
  }, [slowRev]);
  const tiers = useMemo(() => [...new Set(known.map((i) => i.tier))].sort((a, b) => a - b), [known]);

  const q = query.trim().toLowerCase();
  const shown = known.filter((i) => (tier === null || i.tier === tier) && (!q || i.name.toLowerCase().includes(q)));
  const filters = (q ? 1 : 0) + (tier !== null ? 1 : 0);
  const sel = known.find((i) => i.i === picked) ?? shown[0] ?? null;

  const usedIn = sel ? known.filter((k) => !k.raw && hasInput(k, sel.i)) : [];
  const tried = new Set(usedIn.map((k) => k.machine));
  const unlocked = (k: Kind) => kinds.find((x) => x.kind === k)?.unlocked ?? false;
  const clear = () => {
    setQuery('');
    setTier(null);
  };

  return (
    <Drawer title="Notebook" glyph="book" wide>
      <div className="notebook">
        <div className="nb-list">
          <div className="search">
            <Glyph name="search" size={12} />
            <input className="field" type="search" placeholder="Search known items" aria-label="Search known items" aria-keyshortcuts="/" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="chips" role="group" aria-label="Filter by tier">
            <button type="button" className={`chip${tier === null ? ' on' : ''}`} aria-pressed={tier === null} onClick={() => setTier(null)}>
              All tiers
            </button>
            {tiers.map((t) => (
              <button key={t} type="button" className={`chip${tier === t ? ' on' : ''}`} aria-pressed={tier === t} onClick={() => setTier(t)}>
                Tier {t}
              </button>
            ))}
            {filters > 0 && (
              <button type="button" className="link-btn" onClick={clear}>
                Clear filters ({filters})
              </button>
            )}
          </div>
          {shown.length === 0 ? (
            <Empty title="No items match" text="Try another name or tier." action={<button type="button" className="btn metal" onClick={clear}>Clear filters</button>} />
          ) : (
            <ul className="nb-items" role="listbox" aria-label="Known items">
              {shown.map((i) => (
                <li key={i.i}>
                  <button type="button" role="option" aria-selected={sel?.i === i.i} className={`nb-item${sel?.i === i.i ? ' on' : ''}`} onClick={() => setPicked(i.i)}>
                    <ItemIcon item={i} size={20} />
                    <span className="grow">{i.name}</span>
                    {i.owner === 1 && <Glyph name="stamp" size={10} />}
                    <span className="muted small num">T{i.tier}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">{known.length} items known</p>
        </div>

        {sel && (
          <article className="nb-detail" aria-label={sel.name}>
            <div className="nb-hero">
              <ItemIcon item={sel} size={64} />
              <div>
                <h3>{sel.name}</h3>
                <p className="muted small">
                  Tier {sel.tier}
                  {sel.scrap ? ' · scrap, cannot be patented' : ''}
                  {sel.owner === 1 ? ' · your patent' : sel.owner >= 2 ? ' · a rival holds the patent' : ''}
                </p>
                <p className="small">
                  Price <Money value={sel.price} /> · {sel.raw ? 'dug' : sel.made ? 'made' : 'not made yet'} · in the warehouse <span className="num">{short(sel.stock)}</span>
                </p>
              </div>
            </div>
            <KeepSwitch i={sel.i} />

            <h4>How it is made</h4>
            <ul className="tree">
              <Tree i={sel.i} seen={new Set()} />
            </ul>

            {!sel.scrap && (
              <>
                <h4>Not tried yet</h4>
                <ul className="untried">
                  {ONE_INPUT.filter((m) => !tried.has(m)).map((m) => (
                    <li key={m} className={unlocked(m) ? '' : 'locked'}>
                      <KindIcon kind={m} size={20} />
                      <span>{KIND_NAME[m]}</span>
                      {!unlocked(m) && <span className="muted small">Charter {UNLOCKED_BY[m]}</span>}
                    </li>
                  ))}
                  {TWO_INPUT.map((m) => {
                    const partners = usedIn.filter((k) => k.machine === m).length;
                    return (
                      <li key={m} className={unlocked(m) ? '' : 'locked'}>
                        <KindIcon kind={m} size={20} />
                        <span>{KIND_NAME[m]}</span>
                        <span className="muted small">{partners === 0 ? 'with any partner' : `tried with ${partners} partner${partners > 1 ? 's' : ''}`}</span>
                        {!unlocked(m) && <span className="muted small">Charter {UNLOCKED_BY[m]}</span>}
                      </li>
                    );
                  })}
                </ul>
                {ONE_INPUT.every((m) => tried.has(m)) && <p className="muted small">Every single-input machine has had a go at this one.</p>}
              </>
            )}

            {usedIn.length > 0 && (
              <>
                <h4>Goes into</h4>
                <ul className="chips">
                  {usedIn.map((k) => (
                    <li key={k.i}>
                      <button type="button" className="chip" onClick={() => setPicked(k.i)}>
                        <ItemIcon item={k} size={16} />
                        {k.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </article>
        )}
      </div>
    </Drawer>
  );
}
