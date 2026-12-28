import { useMemo, useState } from 'react';
import type { Charter } from '../core/core';
import { Kind, NONE } from '../core/ids';
import { inputsOf, stepsTo } from '../game/recipes';
import { session } from '../game/session';
import { KIND_NAME, whereIs } from '../game/slots';
import { useGame } from '../game/store';
import { Bar, Glyph, ItemIcon, KindIcon } from './common';

const RECIPES_KEY = 'pixembly.charterRecipes';

/** The player's last choice, or null for the default: open, or nobody would know how to make the goods. */
function savedRecipes(): boolean | null {
  try {
    const v = localStorage.getItem(RECIPES_KEY);
    return v === null ? null : v === 'open';
  } catch {
    return null;
  }
}

/** The way to a goal from what the player already makes, one machine per line, first step on top. */
function Steps({ goal, label }: { goal: number; label: string }) {
  return (
    <ol className="how" aria-label={`How ${label} is made`}>
      {stepsTo(goal, (i) => session.item(i)).map((i) => {
        const info = session.item(i)!;
        const machine = info.machine as Kind;
        return (
          <li key={i}>
            <span className="how-out">
              <ItemIcon item={info} size={16} />
              {info.name}
            </span>
            <span className="how-in">
              <span title={KIND_NAME[machine]} role="img" aria-label={`${KIND_NAME[machine]} with`}>
                <KindIcon kind={machine} size={16} />
              </span>
              {inputsOf(info)
                .map((x) => session.item(x)?.name ?? '?')
                .join(' + ')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Charter 8 is a sequence, not a pile: the hall, five patented exhibits, then the jury. */
function ExhibitionSteps({ charter }: { charter: Charter }) {
  const exhibits = charter.goals[0];
  const jury = charter.goals[1];
  const shown = (exhibits?.have ?? 0) > 0;
  return (
    <ol className="charter-steps">
      <li className={shown ? 'done' : ''}>
        Build the Exhibition Hall ({whereIs(Kind.hall)}).
      </li>
      <li className={exhibits && exhibits.have >= exhibits.need ? 'done' : ''}>Belt in five different items you hold the patent for.</li>
      <li className={jury && jury.have >= jury.need ? 'done' : ''}>
        Call the jury in the{' '}
        <button type="button" className="link-btn" onClick={() => session.openPanel('exhibition')}>
          Exhibition panel
        </button>
        .
      </li>
    </ol>
  );
}

export function CharterCard() {
  const open = useGame((s) => s.charterOpen);
  const rev = useGame((s) => s.rev);
  const charterN = useGame((s) => s.hud?.charter ?? 0);
  const hint = useGame((s) => s.tutorial?.hint === 'charter');
  const charter = useMemo(() => (open ? session.charter() : null), [open, rev]);
  const [chosen, setChosen] = useState(savedRecipes);
  if (!open || !charter || charterN === 0) return null;
  const endless = charterN > 8;
  const recipes = chosen ?? true;
  const toggle = () => {
    setChosen(!recipes);
    try {
      localStorage.setItem(RECIPES_KEY, recipes ? 'closed' : 'open');
    } catch {
      // Private mode without storage: the choice lasts for this visit only.
    }
  };

  return (
    <section className={`panel charter-card${hint ? ' guide' : ''}`} aria-label="Charter">
      <header className="panel-head">
        <h2>
          <Glyph name="scroll" />
          {endless ? 'Endless works' : `Charter ${charter.n}`}
        </h2>
        {!endless && (
          <button type="button" className="icon-btn" aria-expanded={recipes} aria-label={recipes ? 'Fold the charter card' : 'Show how each goal is made'} title={recipes ? 'Fold' : 'How each goal is made'} onClick={toggle}>
            <Glyph name={recipes ? 'up' : 'down'} size={12} />
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Hide the charter card" onClick={() => session.store.setState({ charterOpen: false })}>
          <Glyph name="close" size={12} />
        </button>
      </header>
      <p className="charter-title">{charter.title}</p>
      {(recipes || endless) && <p className="charter-text">{charter.text}</p>}
      {charter.n === 8 && recipes && <ExhibitionSteps charter={charter} />}
      {charter.goals.length > 0 && (
        <ul className="goals">
          {charter.goals.map((g, i) => {
            const done = g.have >= g.need;
            const item = g.item >= 0 && g.item !== NONE;
            return (
              <li key={i} className={done ? 'done' : ''}>
                {item ? (
                  <ItemIcon item={session.item(g.item)} size={20} />
                ) : (
                  <span className="goal-glyph">
                    <Glyph name={/patent/i.test(g.label) ? 'stamp' : 'trophy'} size={14} />
                  </span>
                )}
                <span className="goal-label">{g.label}</span>
                <span className="goal-count num">
                  {Math.min(g.have, g.need)}/{g.need}
                </span>
                <Bar value={g.need > 0 ? g.have / g.need : 1} label={`${g.label} progress`} tone={done ? 'orange' : 'blue'} />
                {item && recipes && !done && (
                  <Steps goal={g.item} label={g.label} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {recipes && charter.unlocks.length > 0 && (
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
