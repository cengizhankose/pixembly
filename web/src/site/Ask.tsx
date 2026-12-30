import { useRef, useState } from 'react';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { readable } from './client';

/**
 * For players who joined before play history was asked about (`track` null while signed in): asked once, beside
 * the menu and never in its way. Storage being down also reads as null, so ignoring the card costs nothing.
 */
export function Ask() {
  const track = useGame((s) => s.track);
  const [busy, setBusy] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef<HTMLParagraphElement>(null);

  if (saved !== null) {
    return (
      <section className="ask panel" aria-label="Sharing how you play">
        <p ref={done} className="muted small" role="status" tabIndex={-1}>
          {saved ? 'Thanks! ' : 'No problem. '}You can change this any time in Settings.
        </p>
      </section>
    );
  }
  if (track !== null) return null;

  const answer = async (yes: boolean) => {
    setBusy(yes);
    setError(null);
    try {
      await session.setConsent(yes);
    } catch (e) {
      setError(`Your answer was not saved. ${readable(e)}`);
      setBusy(null);
      return;
    }
    setSaved(yes);
    // The buttons are gone: the thanks line keeps the keyboard in the card.
    requestAnimationFrame(() => done.current?.focus());
  };

  return (
    <section className="ask panel" aria-labelledby="ask-title" aria-describedby="ask-text">
      <h2 id="ask-title" className="ask-title">
        Share how you play?
      </h2>
      <p id="ask-text" className="muted small">
        Optional, to help improve the game. Keeps your visits, play time, charters, inventions, patents, panels opened,
        browser and screen size with your email, for up to 180 days. Switching it off in Settings deletes it.{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          Privacy notice
        </a>
      </p>
      <div className="ask-actions">
        <button type="button" className="btn metal" disabled={busy !== null} aria-busy={busy === true} onClick={() => void answer(true)}>
          {busy === true ? 'Saving…' : 'Yes, share'}
        </button>
        <button type="button" className="btn metal" disabled={busy !== null} aria-busy={busy === false} onClick={() => void answer(false)}>
          {busy === false ? 'Saving…' : 'No thanks'}
        </button>
      </div>
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
