import { useMemo } from 'react';
import { Kind } from '../core/ids';
import { duration, short } from '../game/format';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { Drawer, Empty, ItemIcon } from './common';
import { portrait } from './portrait';

const SLOTS = 5;

export function ExhibitionPanel() {
  const rev = useGame((s) => s.rev);
  const slowRev = useGame((s) => s.slowRev);
  const unlocked = useGame((s) => s.kinds.some((k) => k.kind === Kind.hall && k.unlocked));
  const ex = useMemo(() => session.exhibition(), [rev]);
  const rivals = useMemo(() => session.rivals(), [slowRev]);

  if (!unlocked || !ex) {
    return (
      <Drawer title="Great Exhibition" glyph="trophy">
        <Empty title="The Exhibition Hall is not yet yours" text="Fulfil Charter 7, The Iron Road, to build the hall. Then feed it five different inventions you hold the patent for." />
      </Drawer>
    );
  }

  const best = Math.max(0, ...ex.rival_scores);
  const rows = [
    { name: 'Your works', score: ex.score, you: true, id: -1, color: 0 },
    ...ex.rival_scores.map((score, i) => ({ name: rivals[i]?.firm ?? `Rival ${i + 1}`, score, you: false, id: rivals[i]?.id ?? i, color: rivals[i]?.color ?? 0x7a8698 })),
  ].sort((a, b) => b.score - a.score);
  const top = Math.max(1, ...rows.map((r) => r.score));
  const points = ex.points;
  const lost = !ex.won && ex.retry_in > 0;
  // After a lost call, the stand with the fewest points is the one to swap.
  let weakest = -1;
  if (lost && points) {
    for (let s = 0; s < ex.exhibits.length; s++) {
      if (points[s] !== undefined && (weakest < 0 || points[s]! < points[weakest]!)) weakest = s;
    }
  }
  const weakestName = weakest < 0 ? null : (session.item(ex.exhibits[weakest]!)?.name ?? 'that exhibit');

  return (
    <Drawer title="Great Exhibition" glyph="trophy">
      <p className="muted small">The jury looks for five different patented inventions; rarer, finer work scores higher.</p>
      <ol className="exhibits">
        {Array.from({ length: SLOTS }, (_, slot) => {
          const i = ex.exhibits[slot];
          const info = i === undefined ? null : session.item(i);
          return (
            <li key={slot} className={`exhibit${info ? '' : ' empty-slot'}${slot === weakest ? ' weakest' : ''}`}>
              {info ? (
                <>
                  <ItemIcon item={info} size={40} />
                  <span className="small">{info.name}</span>
                  {points?.[slot] !== undefined && <span className="exhibit-points num">{short(points[slot]!)} pts</span>}
                  <button type="button" className="link-btn" onClick={() => session.withdrawExhibit(slot)} aria-label={`Withdraw ${info.name} from the hall`}>
                    Withdraw
                  </button>
                </>
              ) : (
                <span className="muted small">Empty stand</span>
              )}
            </li>
          );
        })}
      </ol>

      <h3>Scores</h3>
      <ul className="scores">
        {rows.map((r) => (
          <li key={r.name} className={r.you ? 'you' : ''}>
            {r.you ? <span className="portrait you-mark" aria-hidden="true">You</span> : <img className="pix portrait" src={portrait(r.id, r.color)} width={32} height={32} alt="" aria-hidden="true" />}
            <span className="grow">{r.name}</span>
            <span className="score-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${r.score / top})` }} />
            </span>
            <span className="num">{short(r.score)}</span>
          </li>
        ))}
      </ul>

      {ex.won ? (
        <p className="win-note">The jury awarded you the Great Exhibition.</p>
      ) : (
        <>
          <button type="button" data-judge className="btn orange big wide" disabled={!ex.ready || ex.retry_in > 0} onClick={() => session.judge()}>
            Call the jury
          </button>
          <p className="muted small">
            {ex.retry_in > 0
              ? `The jury returns in ${duration(ex.retry_in)}. ${
                  weakestName
                    ? `Weakest: stand ${weakest + 1}, ${weakestName} (${short(points![weakest]!)} pts). Swap it for finer work.`
                    : 'Swap in finer exhibits meanwhile.'
                }`
              : ex.ready
              ? ex.score > best
                ? 'Your hall leads. The jury is ready when you are.'
                : 'A rival scores higher. Swap in finer exhibits before calling, or risk it.'
              : `Fill all ${SLOTS} stands with different patented inventions to call the jury.`}
          </p>
        </>
      )}
    </Drawer>
  );
}
