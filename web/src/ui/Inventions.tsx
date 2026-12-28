import { useEffect, useState } from 'react';
import { short } from '../game/format';
import { session } from '../game/session';
import { useGame, type InventionCard } from '../game/store';
import { Glyph, ItemIcon, Money, recipeText } from './common';

/** Ordinary cards step aside on their own; the Patent Office badge keeps the claim. */
const AUTO_DISMISS_MS = 20_000;

function Card({ card, more }: { card: InventionCard; more: number }) {
  useGame((s) => s.slowRev);
  const money = useGame((s) => s.hud?.money ?? 0);
  const patents = useGame((s) => s.hud?.patents ?? 0);
  const tutorialPatent = useGame((s) => s.tutorial?.hint === 'patent');
  const [held, setHeld] = useState(false);
  const info = session.item(card.item);

  useEffect(() => {
    if (card.first || held || card.stamped) return;
    const t = window.setTimeout(() => session.dismissInvention(card.item), AUTO_DISMISS_MS);
    return () => window.clearTimeout(t);
  }, [card.item, card.first, card.stamped, held]);

  if (!info) return null;
  const rival = info.owner >= 2;
  // Not in the period catalogue and not dug: the engine made it up from this factory's own combination.
  const novel = !info.curated && !info.raw;
  // The reason to pay is spelled out until the player has a few patents; after that it would only nag.
  const learning = patents < 3;
  return (
    <article
      className={`invention panel${card.first ? ' first' : ''}${novel ? ' novel' : ''}${card.stamped ? ' stamped' : ''}${more > 0 ? ' stacked' : ''}`}
      aria-label={`New invention: ${info.name}`}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <header className="invention-head">
        <span className="invention-kicker">{card.first ? 'Your first invention!' : novel ? 'A true invention' : 'New invention'}</span>
        <button type="button" className="icon-btn" aria-label={`Dismiss ${info.name}`} onClick={() => session.dismissInvention(card.item)}>
          <Glyph name="close" size={12} />
        </button>
      </header>
      <div className="invention-body">
        <span className="invention-icon">
          <ItemIcon item={info} size={card.first ? 80 : 56} />
        </span>
        <div className="grow">
          <h2 className="invention-name">{info.name}</h2>
          <p className="small muted">{recipeText(info)}</p>
          <p className="small">
            Worth <Money value={info.price} /> each
          </p>
          {novel && <p className="small novel-line">Nobody has made this before. The name and the look are yours to patent.</p>}
        </div>
      </div>
      {card.stamped ? (
        <p className="stamp-mark" role="status">
          Patented
        </p>
      ) : rival ? (
        <div className="actions">
          <p className="small grow">A rival already holds this patent.</p>
          <button type="button" className="btn blue" disabled={money < info.license} onClick={() => session.license(info.i)}>
            Buy license · <Money value={info.license} />
          </button>
        </div>
      ) : info.owner === 1 ? null : (
        <div className="actions">
          {learning && (
            <p className="small patent-why">
              A patent adds 50% to every sale of it and brings royalties from rivals. Leave it, and a rival may file first and take 30% of your sales.
            </p>
          )}
          <button
            type="button"
            className={`btn orange${tutorialPatent ? ' guide' : ''}`}
            disabled={money < info.fee}
            onClick={() => session.patent(info.i)}
            aria-label={`File patent for ${info.name}, fee ${short(info.fee)}`}
          >
            <Glyph name="stamp" size={12} /> File patent · <Money value={info.fee} />
          </button>
          <button type="button" className="btn metal" onClick={() => session.dismissInvention(card.item)}>
            Later
          </button>
          {money < info.fee && <span className="small muted">Needs {short(info.fee - money)} more</span>}
        </div>
      )}
    </article>
  );
}

export function Inventions() {
  const cards = useGame((s) => s.inventions);
  const money = useGame((s) => s.hud?.money ?? 0);
  const [expanded, setExpanded] = useState(false);
  if (cards.length === 0) return null;
  const top = cards[cards.length - 1]!;
  const rest = cards.slice(0, -1).reverse();
  // The card on screen counts too: "File all" means every open invention, not only the ones below it.
  const open = cards.filter((c) => !c.stamped).map((c) => session.item(c.item)).filter((i) => i !== null && i.owner === 0);
  const fee = open.reduce((s, i) => s + (i?.fee ?? 0), 0);

  return (
    <div className="inventions" aria-live="polite">
      <Card key={top.item} card={top} more={rest.length} />
      {rest.length > 0 && (
        <div className="invention-stack panel">
          <div className="stack-row">
            <button type="button" className="link-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Hide' : 'Show'} {rest.length} more invention{rest.length > 1 ? 's' : ''}
            </button>
            {open.length > 1 && (
              <button type="button" className="btn orange tiny" disabled={money < fee} onClick={() => session.patentAll(open.map((i) => i!.i))}>
                File all {open.length} · <Money value={fee} />
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => session.dismissAllInventions()}>
              Dismiss all
            </button>
          </div>
          {expanded && (
            <ul className="stack-list">
              {rest.map((c) => {
                const info = session.item(c.item);
                if (!info) return null;
                return (
                  <li key={c.item}>
                    <ItemIcon item={info} size={20} />
                    <span className="grow">{info.name}</span>
                    {c.stamped || info.owner === 1 ? (
                      <span className="small muted">Patented</span>
                    ) : info.owner === 0 ? (
                      <button type="button" className="btn orange tiny" disabled={money < info.fee} onClick={() => session.patent(info.i)}>
                        File · <Money value={info.fee} />
                      </button>
                    ) : (
                      <span className="small muted">Rival patent</span>
                    )}
                    <button type="button" className="icon-btn" aria-label={`Dismiss ${info.name}`} onClick={() => session.dismissInvention(c.item)}>
                      <Glyph name="close" size={10} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
