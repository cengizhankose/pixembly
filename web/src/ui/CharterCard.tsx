import { useMemo } from 'react';
import { session } from '../game/session';
import { KIND_NAME } from '../game/slots';
import { useGame } from '../game/store';
import { Bar, Glyph, ItemIcon, KindIcon } from './common';

export function CharterCard() {
  const open = useGame((s) => s.charterOpen);
  const rev = useGame((s) => s.rev);
  const charterN = useGame((s) => s.hud?.charter ?? 0);
  const hint = useGame((s) => s.tutorial?.hint === 'charter');
  const charter = useMemo(() => (open ? session.charter() : null), [open, rev]);
  if (!open || !charter || charterN === 0) return null;
  const endless = charterN > 8;

  return (
    <section className={`panel charter-card${hint ? ' guide' : ''}`} aria-label="Charter">
      <header className="panel-head">
        <h2>
          <Glyph name="scroll" />
          {endless ? 'Endless works' : `Charter ${charter.n}`}
        </h2>
        <button type="button" className="icon-btn" aria-label="Hide the charter card" onClick={() => session.store.setState({ charterOpen: false })}>
          <Glyph name="close" size={12} />
        </button>
      </header>
      <p className="charter-title">{charter.title}</p>
      <p className="charter-text">{charter.text}</p>
      {charter.goals.length > 0 && (
        <ul className="goals">
          {charter.goals.map((g, i) => {
            const done = g.have >= g.need;
            return (
              <li key={i} className={done ? 'done' : ''}>
                <ItemIcon item={g.item >= 0 ? session.item(g.item) : null} size={20} />
                <span className="goal-label">{g.label}</span>
                <span className="goal-count num">
                  {Math.min(g.have, g.need)}/{g.need}
                </span>
                <Bar value={g.need > 0 ? g.have / g.need : 1} label={`${g.label} progress`} tone={done ? 'orange' : 'blue'} />
              </li>
            );
          })}
        </ul>
      )}
      {charter.unlocks.length > 0 && (
        <div className="unlocks">
          <span className="muted small">Unlocks</span>
          {charter.unlocks.map((k) => (
            <span key={k} className="unlock" title={KIND_NAME[k]}>
              <KindIcon kind={k} size={20} />
              <span>{KIND_NAME[k]}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
