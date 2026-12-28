import { useMemo, useState } from 'react';
import type { BuildingInfo } from '../core/core';
import { Kind, NONE } from '../core/ids';
import { session } from '../game/session';
import { KIND_ABOUT, KIND_NAME } from '../game/slots';
import { useGame } from '../game/store';
import { Bar, Glyph, ItemIcon, ItemName, KindIcon } from './common';

const TWO_INPUTS: readonly Kind[] = [Kind.assembler, Kind.vat];
const MACHINES: readonly Kind[] = [Kind.furnace, Kind.press, Kind.lathe, Kind.loom, Kind.assembler, Kind.vat];

function statusLine(b: BuildingInfo): { label: string; tone: string; why: string | null } {
  const status = b.status & 0xff;
  const boosted = (b.status & 256) !== 0 || b.boosted;
  const extra = boosted ? ' · boosted by steam' : '';
  if (status === 1) return { label: `Working${extra}`, tone: 'ok', why: null };
  if (status === 3) return { label: 'No fuel', tone: 'bad', why: 'Belt coal, coke or charcoal into it to raise steam.' };
  if (status === 2) {
    const why =
      b.kind <= Kind.express
        ? 'The tile ahead is full or takes nothing. Check where the arrow points.'
        : b.kind === Kind.extractor
          ? 'Its output is backed up. Run a belt away from its arrow.'
          : 'Its output is backed up. Belt the arrow side to a depot or another machine.';
    return { label: `Blocked${extra}`, tone: 'bad', why };
  }
  let why: string | null = null;
  if (TWO_INPUTS.includes(b.kind)) {
    if (b.waiting) {
      const held = b.buffer.find((x) => x.n > 0);
      const name = (held && session.item(held.item)?.name) ?? 'one input';
      why = `Holds ${name} and needs a different second input. Feeding ${name} from every side also works (${name} + ${name}).`;
    } else {
      why = 'Waiting for two inputs from the back or sides: two different things, or the same thing from every side.';
    }
  } else if (MACHINES.includes(b.kind)) {
    why = 'Waiting for input. Bring a belt into its back or sides.';
  } else if (b.kind === Kind.extractor) {
    why = 'Not digging. Make sure it stands on a deposit.';
  } else if (b.kind === Kind.depot || b.kind === Kind.rail) {
    why = 'Waiting for goods.';
  } else if (b.kind === Kind.hall) {
    why = 'Waiting for patented inventions to exhibit.';
  }
  return { label: `Idle${extra}`, tone: 'idle', why };
}

function SorterFilter({ b }: { b: BuildingInfo }) {
  const slowRev = useGame((s) => s.slowRev);
  const [query, setQuery] = useState('');
  const known = useMemo(() => {
    const list = [0, 1, 2, 3, 4, 5, 6, 7, ...session.inventionList()];
    return [...new Set(list)].map((i) => session.item(i)).filter((x) => x !== null);
  }, [slowRev]);
  const q = query.trim().toLowerCase();
  const shown = q ? known.filter((i) => i.name.toLowerCase().includes(q)) : known;
  const current = b.filter === NONE || b.filter < 0 ? NONE : b.filter;
  return (
    <div className="sorter">
      <label className="field-label" htmlFor="sorter-search">
        Sends forward
      </label>
      <p className="muted small">Everything else goes out of the sides.</p>
      <input id="sorter-search" className="field" type="search" placeholder="Search items" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="filter-grid" role="listbox" aria-label="Sorter filter">
        <button type="button" role="option" aria-selected={current === NONE} className={`chip${current === NONE ? ' on' : ''}`} onClick={() => session.configureSorter(b.x, b.y, NONE)}>
          Nothing
        </button>
        {shown.map((i) => (
          <button key={i.i} type="button" role="option" aria-selected={current === i.i} className={`chip${current === i.i ? ' on' : ''}`} onClick={() => session.configureSorter(b.x, b.y, i.i)}>
            <ItemIcon item={i} size={16} />
            {i.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Inspector() {
  const sel = useGame((s) => s.selected);
  const rev = useGame((s) => s.rev);
  const visiting = useGame((s) => s.visiting);
  const b = useMemo(() => (sel ? session.buildingAt(sel.x, sel.y) : null), [sel, rev]);
  if (!sel || !b) return null;
  const st = statusLine(b);
  const deposit = b.kind === Kind.extractor ? session.depositAt(b.x, b.y) : -1;

  return (
    <aside className="panel inspector" aria-label={`${KIND_NAME[b.kind]} inspector`}>
      <header className="panel-head">
        <h2>
          <KindIcon kind={b.kind} size={20} />
          {KIND_NAME[b.kind]}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close the inspector" onClick={() => session.select(null)}>
          <Glyph name="close" size={12} />
        </button>
      </header>
      <p className="muted small">{KIND_ABOUT[b.kind]}</p>
      <p className={`status status-${st.tone}`}>
        <span className="dot" aria-hidden="true" />
        {st.label}
      </p>
      {st.why && <p className="why">{st.why}</p>}
      {(b.status & 0xff) === 1 && <Bar value={b.progress} label="Work progress" />}

      {deposit >= 0 && (
        <div className="kv">
          <span className="muted">Digging</span>
          <ItemName i={deposit} />
        </div>
      )}
      {b.recipe && (
        <div className="recipe-row">
          <span className="muted">Making</span>
          <span className="recipe-flow">
            <ItemIcon item={session.item(b.recipe.a)} size={20} />
            {b.recipe.b !== NONE && b.recipe.b >= 0 && (
              <>
                <span aria-hidden="true">+</span>
                <ItemIcon item={session.item(b.recipe.b)} size={20} />
              </>
            )}
            <span aria-hidden="true">→</span>
            <ItemName i={b.recipe.out} />
          </span>
        </div>
      )}
      {b.buffer.length > 0 && (
        <div className="kv">
          <span className="muted">Holding</span>
          <span className="slots">
            {b.buffer.map((x) => (
              <span key={x.item} className="slot" title={session.item(x.item)?.name}>
                <ItemIcon item={session.item(x.item)} size={20} />
                <span className="num">{x.n}</span>
              </span>
            ))}
          </span>
        </div>
      )}
      {b.out.length > 0 && (
        <div className="kv">
          <span className="muted">Ready</span>
          <span className="slots">
            {b.out.map((i, n) => (
              <span key={n} className="slot" title={session.item(i)?.name}>
                <ItemIcon item={session.item(i)} size={20} />
              </span>
            ))}
          </span>
        </div>
      )}
      {b.kind === Kind.drive && (
        <div className="kv">
          <span className="muted">Fuel</span>
          <Bar value={b.fuel} label="Fuel" tone="orange" />
        </div>
      )}
      {b.kind === Kind.sorter && !visiting && <SorterFilter b={b} />}

      {!visiting && (
        <div className="actions">
          <button type="button" className="btn metal" onClick={() => session.rotateAt(b.x, b.y, false)}>
            <Glyph name="rotate" size={10} /> Rotate (R)
          </button>
          <button
            type="button"
            className="btn metal"
            onClick={() => {
              const group: Parameters<typeof session.pushUndo>[0] = [];
              session.removeAt(b.x, b.y, group);
              session.pushUndo(group);
            }}
          >
            <Glyph name="trash" size={10} /> Remove (X)
          </button>
          {b.kind > Kind.express && (
            <button type="button" className="btn metal" onClick={() => session.pack(b.x, b.y)} title="Keeps the machine in a crate to place again or sell; no money back">
              <Glyph name="box" size={10} /> Pack into crate
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
