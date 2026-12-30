import { useEffect, useRef, useState, type FormEvent } from 'react';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { readable } from './client';

/** The public site's gate, in place of the title menu buttons: an address, then the factory. */
export function Gate({ onJoined }: { onJoined: () => void }) {
  const hasSave = useGame((s) => s.hasSave);
  const [email, setEmail] = useState('');
  const [news, setNews] = useState(false);
  const [track, setTrack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  // A phone keyboard would cover the panel before the player has read it; with a mouse the field is ready.
  useEffect(() => {
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, []);

  const fail = (text: string) => {
    setError(text);
    setBusy(false);
    field.current?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const value = email.trim();
    if (!value) return fail('Enter your email address to start.');
    if (field.current && !field.current.validity.valid) return fail('That does not look like an email address. Check it once more.');
    setBusy(true);
    setError(null);
    try {
      await session.join(value, news, track);
    } catch (err) {
      return fail(readable(err));
    }
    onJoined();
  };

  return (
    <form className="gate" onSubmit={(e) => void submit(e)} noValidate aria-label="Enter your email to play">
      <p className="gate-note small">
        {hasSave
          ? 'Welcome back. Your factory is still saved in this browser.'
          : 'Build a factory, invent goods nobody has made, and patent them first. Free, in your browser.'}
      </p>
      <label htmlFor="gate-email" className="field-label">
        Your email
      </label>
      <input
        ref={field}
        id="gate-email"
        className="field"
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        enterKeyHint="go"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={254}
        value={email}
        aria-invalid={error !== null}
        aria-describedby={error ? 'gate-error gate-why' : 'gate-why'}
        onChange={(e) => setEmail(e.target.value)}
      />
      {error && (
        <p id="gate-error" className="error-text small" role="alert">
          {error}
        </p>
      )}
      <label className="check small">
        <input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} />
        Email me when Pixembly gets something new
      </label>
      <label className="check small">
        <input type="checkbox" checked={track} aria-describedby="gate-track-why" onChange={(e) => setTrack(e.target.checked)} />
        Share how I play, to help improve the game
      </label>
      <p id="gate-track-why" className="check-note muted small">
        Optional. Visits, play time, charters, inventions, patents, panels opened, browser and screen size, kept with
        your email for up to 180 days. Switching it off in Settings deletes it.
      </p>
      <button type="submit" className="btn orange big" disabled={busy} aria-busy={busy}>
        {busy ? 'Opening the gates…' : 'Start playing'}
      </button>
      <p id="gate-why" className="muted small">
        Asked so the maker can answer your feedback and see who plays.{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          Privacy notice
        </a>
      </p>
    </form>
  );
}
