import { useMemo } from 'react';
import type { ItemInfo } from '../core/core';
import { NONE } from '../core/ids';
import { rgb, short } from '../game/format';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { Bar, Drawer, Empty, ItemIcon, Money, recipeText } from './common';
import { portrait } from './portrait';

export function patentable(i: ItemInfo): boolean {
  return i.owner === 0 && !i.raw && !i.scrap;
}

export function PatentOffice() {
  const slowRev = useGame((s) => s.slowRev);
  const money = useGame((s) => s.hud?.money ?? 0);
  const data = useMemo(() => {
    const items = session
      .inventionList()
      .map((i) => session.item(i))
      .filter((x): x is ItemInfo => x !== null && !x.raw && !x.scrap);
    return {
      open: items.filter(patentable).sort((a, b) => b.value - a.value),
      rival: items.filter((i) => i.owner >= 2),
      mine: items.filter((i) => i.owner === 1),
      rivals: session.rivals(),
    };
  }, [slowRev]);
  // `owner` 2..4 names the rivals in query order.
  const firm = (owner: number) => data.rivals[owner - 2];
  const allFee = data.open.reduce((s, i) => s + i.fee, 0);

  return (
    <Drawer title="Patent Office" glyph="stamp" wide>
      <section aria-labelledby="po-open">
        <div className="section-head">
          <h3 id="po-open">Ready to patent</h3>
          {data.open.length > 1 && (
            <button type="button" className="btn orange tiny" disabled={money < allFee} onClick={() => session.patentAll(data.open.map((i) => i.i))}>
              File all {data.open.length} · <Money value={allFee} />
            </button>
          )}
        </div>
        {data.open.length === 0 ? (
          <Empty
            title="Nothing to patent right now"
            text="Run an item through a machine it has not met before. The Notebook (N) shows which machines each item has not tried."
            action={
              <button type="button" className="btn blue" onClick={() => session.openPanel('notebook')}>
                Open the Notebook
              </button>
            }
          />
        ) : (
          <ul className="cards">
            {data.open.map((i) => (
              <li key={i.i} className="patent-row">
                <ItemIcon item={i} size={40} />
                <div className="grow">
                  <p className="row-title">{i.name}</p>
                  <p className="muted small">{recipeText(i)}</p>
                  <p className="small">
                    Sells for <Money value={i.price} />; with the patent +50% on every sale and royalties from rivals who sell it.
                  </p>
                </div>
                <button type="button" data-patent={i.i} className="btn orange" disabled={money < i.fee} onClick={() => session.patent(i.i)} aria-label={`File patent for ${i.name}, fee ${short(i.fee)}`}>
                  File patent · <Money value={i.fee} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="po-race">
        <h3 id="po-race">The race</h3>
        <ul className="rivals">
          {data.rivals.map((r) => {
            const target = r.target === NONE || r.target < 0 ? null : session.item(r.target);
            return (
              <li key={r.id} className="rival">
                <img className="pix portrait" src={portrait(r.id, r.color)} width={48} height={48} alt="" aria-hidden="true" style={{ borderColor: rgb(r.color) }} />
                <div className="grow">
                  <p className="row-title">
                    {r.name} <span className="muted">· {r.firm}</span>
                  </p>
                  <p className="small muted">
                    <span className="num">{r.patents}</span> patents · score <span className="num">{short(r.score)}</span>
                  </p>
                  {target ? (
                    <>
                      <p className="small">
                        Working on <strong>{target.name}</strong> <span className="num">{Math.round(r.progress * 100)}%</span>
                      </p>
                      <Bar value={r.progress} label={`${r.firm} progress on ${target.name}`} tone="metal" />
                    </>
                  ) : (
                    <p className="small muted">Between projects.</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {data.rival.length > 0 && (
        <section aria-labelledby="po-rival">
          <h3 id="po-rival">Rival patents</h3>
          <p className="muted small">Without a license 30% of every sale goes to the patent holder.</p>
          <ul className="cards">
            {data.rival.map((i) => (
              <li key={i.i} className="patent-row">
                <ItemIcon item={i} size={32} />
                <div className="grow">
                  <p className="row-title">{i.name}</p>
                  <p className="muted small">Held by {firm(i.owner)?.firm ?? 'a rival'}</p>
                </div>
                <button type="button" className="btn blue" disabled={money < i.license} onClick={() => session.license(i.i)} aria-label={`Buy a license for ${i.name}, ${short(i.license)}`}>
                  Buy license · <Money value={i.license} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="po-mine">
        <h3 id="po-mine">Your patents</h3>
        {data.mine.length === 0 ? (
          <p className="muted small">None yet. Your first invention can be your first patent.</p>
        ) : (
          <ul className="chips">
            {data.mine.map((i) => (
              <li key={i.i} className="chip">
                <ItemIcon item={i} size={16} />
                {i.name}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Drawer>
  );
}
