import { duration } from '../game/format';
import type { Telegram } from '../game/saves';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { tutorialText } from '../game/tutorial';
import { Drawer, Empty, Glyph, Money } from './common';

const KIND_LABEL: Record<Telegram['kind'], string> = {
  tutorial: 'Instruction',
  story: 'Telegram',
  market: 'Market',
  rival: 'Rivals',
};

function Slip({ t, onClose }: { t: Telegram; onClose?: () => void }) {
  return (
    <article className={`telegram t-${t.kind}`}>
      <header>
        <span className="t-kind">{KIND_LABEL[t.kind]}</span>
        <span className="t-time num">{duration(t.tick)}</span>
        {onClose && (
          <button type="button" className="t-close" aria-label="Dismiss telegram" onClick={onClose}>
            <Glyph name="close" size={10} />
          </button>
        )}
      </header>
      <h3>{t.title}</h3>
      <p>{t.text}</p>
      {t.money !== undefined && (
        <p className="t-bonus">
          Bonus paid <Money value={t.money} />
        </p>
      )}
    </article>
  );
}

/** The current tutorial step, pinned; it never blocks the factory. */
export function TutorialSlip() {
  const step = useGame((s) => s.tutorial);
  const visiting = useGame((s) => s.visiting);
  if (!step || visiting) return null;
  return (
    <aside className="telegram t-tutorial pinned" aria-live="polite" aria-label="Instruction">
      <header>
        <span className="t-kind">Instruction · Charter {step.charter}</span>
      </header>
      <h3>{step.title}</h3>
      <p>{tutorialText(step)}</p>
      <div className="t-actions">
        {step.hint === 'patent' && (
          <button type="button" className="btn orange tiny" onClick={() => session.openPanel('patents')}>
            Open the Patent Office
          </button>
        )}
        <button type="button" className="link-btn" onClick={() => session.skipTutorial()}>
          Skip the instructions
        </button>
      </div>
    </aside>
  );
}

/** New telegrams float for a few seconds, then live in the log. */
export function FloatingTelegrams() {
  const floating = useGame((s) => s.floating);
  const telegrams = useGame((s) => s.telegrams);
  const shown = telegrams.filter((t) => floating.includes(t.id));
  return (
    <div className="floating-telegrams" aria-live="polite">
      {shown.map((t) => (
        <Slip key={t.id} t={t} onClose={() => session.unfloat(t.id)} />
      ))}
    </div>
  );
}

export function TelegramLog() {
  const telegrams = useGame((s) => s.telegrams);
  return (
    <Drawer title="Telegrams" glyph="mail">
      {telegrams.length === 0 ? (
        <Empty title="No telegrams yet" text="News of patents, contracts and charters arrives here." action={<button type="button" className="btn metal" onClick={() => session.openPanel(null)}>Back to the factory</button>} />
      ) : (
        <div className="telegram-log">
          {[...telegrams].reverse().map((t) => (
            <Slip key={t.id} t={t} />
          ))}
        </div>
      )}
    </Drawer>
  );
}
