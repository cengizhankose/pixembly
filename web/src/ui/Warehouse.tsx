import { useMemo, useRef } from 'react';
import { session } from '../game/session';
import { percent, short } from '../game/format';
import { useGame } from '../game/store';
import { Drawer, Empty, Glyph, ItemIcon, Money } from './common';

const TREND_EPS = 0.005;

export function Warehouse() {
  const slowRev = useGame((s) => s.slowRev);
  const rev = useGame((s) => s.rev);
  const rows = useMemo(() => session.warehouse().filter((r) => r.n > 0 || r.keep), [rev]);
  /** Demand a few seconds ago, per item, for the trend arrow. */
  const seen = useRef(new Map<number, { demand: number; trend: number }>());
  const trends = useMemo(() => {
    const out = new Map<number, number>();
    for (const r of rows) {
      const info = session.item(r.item);
      if (!info) continue;
      const before = seen.current.get(r.item);
      const delta = before ? info.demand - before.demand : 0;
      const trend = Math.abs(delta) > TREND_EPS ? Math.sign(delta) : (before?.trend ?? 0);
      seen.current.set(r.item, { demand: info.demand, trend });
      out.set(r.item, trend);
    }
    return out;
  }, [slowRev]);

  const total = rows.reduce((sum, r) => sum + r.n * (session.item(r.item)?.price ?? 0), 0);

  return (
    <Drawer title="Warehouse" glyph="crate">
      <p className="muted small">Depots sell at once. Keep stores up to 200 of an item here for trades, contracts and buildings. Each sale lowers that item's demand; it recovers with time.</p>
      {rows.length === 0 ? (
        <Empty
          title="Nothing kept yet"
          text="Open an item in the Notebook and tick Keep. Its next arrivals at a Depot are stored here instead of sold."
          action={
            <button type="button" className="btn blue" onClick={() => session.openPanel('notebook')}>
              Open the Notebook
            </button>
          }
        />
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="r">Stock</th>
                <th scope="col" className="r">Price</th>
                <th scope="col">Demand</th>
                <th scope="col">Keep</th>
                <th scope="col"><span className="sr-only">Sell</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const info = session.item(r.item);
                const trend = trends.get(r.item) ?? 0;
                return (
                  <tr key={r.item}>
                    <th scope="row">
                      <span className="item-name">
                        <ItemIcon item={info} size={20} />
                        <span>{info?.name ?? '?'}</span>
                      </span>
                    </th>
                    <td className="r num">{short(r.n)}</td>
                    <td className="r">
                      <Money value={info?.price ?? 0} />
                    </td>
                    <td>
                      <span className={`trend t${trend}`}>
                        {trend !== 0 && <Glyph name={trend > 0 ? 'up' : 'down'} size={10} />}
                        <span className="num">{percent(info?.demand ?? 0)}</span>
                        <span className="sr-only">{trend > 0 ? 'rising' : trend < 0 ? 'falling' : 'steady'}</span>
                      </span>
                    </td>
                    <td>
                      <label className="toggle">
                        <input type="checkbox" checked={r.keep} onChange={(e) => session.keep(r.item, e.target.checked)} aria-label={`Keep ${info?.name ?? 'item'} instead of selling`} />
                        <span aria-hidden="true" />
                      </label>
                    </td>
                    <td>
                      <button type="button" className="btn orange tiny" disabled={r.n === 0} onClick={() => session.sell(r.item)} aria-label={`Sell all ${info?.name ?? 'item'}`}>
                        Sell all
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">
            Untick Keep and the next arrivals sell again. Selling all stock here would fetch about <Money value={total} /> now.
          </p>
        </>
      )}
    </Drawer>
  );
}
