import { useMemo } from 'react';
import { duration } from '../game/format';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { Bar, Drawer, Empty, ItemIcon, Money } from './common';

export function Contracts() {
  const rev = useGame((s) => s.rev);
  const list = useMemo(() => session.contracts(), [rev]);
  return (
    <Drawer title="Contracts" glyph="contract">
      <p className="muted small">Customers pay above the market for a batch delivered through your depots. Charter goals are filled first, then accepted contracts.</p>
      {list.length === 0 ? (
        <Empty title="No offers on the board" text="New customers write in every few minutes. A telegram tells you when one does." />
      ) : (
        <ul className="cards">
          {list.map((k) => {
            const item = session.item(k.item);
            return (
              <li key={k.slot} className={`contract${k.accepted ? ' accepted' : ''}`}>
                <div className="contract-head">
                  <ItemIcon item={item} size={32} />
                  <div className="grow">
                    <p className="row-title">
                      <span className="num">{k.need}</span> × {item?.name ?? 'goods'}
                    </p>
                    <p className="muted small">
                      for {k.customer} · {k.expires < 0 ? 'no deadline' : <>offer ends in <span className="num">{duration(k.expires)}</span></>}
                    </p>
                  </div>
                  <span className="pay">
                    Pays <Money value={k.pay} />
                  </span>
                </div>
                {k.accepted ? (
                  <>
                    <Bar value={k.need > 0 ? k.have / k.need : 0} label={`Delivered ${k.have} of ${k.need}`} tone="orange" />
                    <p className="small num">
                      {k.have}/{k.need} delivered
                    </p>
                  </>
                ) : (
                  <div className="actions">
                    <button type="button" data-accept={k.slot} className="btn orange" onClick={() => session.acceptContract(k.slot)}>
                      Accept contract
                    </button>
                    <button type="button" className="btn metal" onClick={() => session.declineContract(k.slot)}>
                      Decline
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}
