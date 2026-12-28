import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { session } from '../game/session';
import { store, useGame } from '../game/store';
import { Dialog, Glyph } from '../ui/common';
import { currentView, feedbackContext, MAX_FEEDBACK, readable, sendFeedback, SiteError, type FeedbackKind } from './client';

const CHOICES: readonly { kind: FeedbackKind; label: string; placeholder: string }[] = [
  { kind: 'bug', label: 'Problem', placeholder: 'What happened, and what did you expect?' },
  { kind: 'idea', label: 'Idea', placeholder: 'What do you wish the game had?' },
  { kind: 'hello', label: 'Just saying hello', placeholder: 'Anything at all.' },
];
/** The counter only shows close to the limit. */
const COUNT_FROM = MAX_FEEDBACK - 400;
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Survives closing the dialog; cleared once sent. */
const draft: { kind: FeedbackKind; text: string } = { kind: 'bug', text: '' };

/**
 * In the factory: bottom right. On phones it sits just above the toolbar strip (hint and variants included),
 * measured, because that strip changes height with the tool in hand.
 */
export function FeedbackButton({ inMenu = false }: { inMenu?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const wrap = document.querySelector<HTMLElement>('.toolbar-wrap');
    const button = ref.current;
    if (inMenu || !wrap || !button) return;
    const place = () => button.style.setProperty('--above-toolbar', `${Math.max(0, window.innerHeight - wrap.getBoundingClientRect().top)}px`);
    const watch = new ResizeObserver(place);
    watch.observe(wrap);
    window.addEventListener('resize', place);
    place();
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [inMenu]);

  return (
    <button ref={ref} type="button" className={`btn metal feedback-btn${inMenu ? ' in-menu' : ''}`} aria-label="Give feedback" onClick={() => session.openPanel('feedback')}>
      <Glyph name="speech" />
      <span>Give feedback</span>
    </button>
  );
}

export function FeedbackDialog() {
  const email = useGame((s) => s.email);
  const [kind, setKindState] = useState(draft.kind);
  const [text, setTextState] = useState(draft.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  const again = useRef(false);

  useEffect(() => {
    if (sent) close.current?.focus();
    else if (again.current) area.current?.focus();
  }, [sent]);

  const setKind = (k: FeedbackKind) => {
    draft.kind = k;
    setKindState(k);
  };
  const setText = (t: string) => {
    draft.text = t;
    setTextState(t);
  };

  const fail = (message: string) => {
    setError(message);
    setBusy(false);
    area.current?.focus();
  };

  const send = async () => {
    if (busy) return;
    const body = text.trim();
    if (!body) return fail('Write a few words first.');
    setBusy(true);
    setError(null);
    try {
      await sendFeedback(kind, body, feedbackContext(store.getState(), currentView()));
    } catch (e) {
      if (e instanceof SiteError && e.status === 401) {
        session.signedOut();
        return fail('This browser is no longer signed in. Enter your email again on the title screen; your text stays here.');
      }
      return fail(readable(e));
    }
    draft.kind = 'bug';
    draft.text = '';
    setTextState('');
    setKindState('bug');
    setBusy(false);
    setSent(true);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send();
    }
  };

  const choice = CHOICES.find((c) => c.kind === kind) ?? CHOICES[0]!;

  return (
    <Dialog title="Give feedback">
      {sent ? (
        <div className="feedback-sent">
          <p role="status">Thank you! Your note is in the post{email ? `, and any reply goes to ${email}` : ''}.</p>
          <div className="actions">
            <button ref={close} type="button" className="btn orange" onClick={() => session.openPanel(null)}>
              Close
            </button>
            <button
              type="button"
              className="btn metal"
              onClick={() => {
                again.current = true;
                setSent(false);
              }}
            >
              Write another
            </button>
          </div>
        </div>
      ) : (
        <form
          className="feedback-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <fieldset className="choices">
            <legend className="field-label">What is it about?</legend>
            <div className="choice-row">
              {CHOICES.map((c) => (
                <label key={c.kind} className="choice">
                  <input type="radio" name="feedback-kind" value={c.kind} checked={kind === c.kind} onChange={() => setKind(c.kind)} />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="feedback-text" className="field-label">
            Your message
          </label>
          <textarea
            ref={area}
            id="feedback-text"
            className="field feedback-text"
            rows={6}
            maxLength={MAX_FEEDBACK}
            placeholder={choice.placeholder}
            value={text}
            readOnly={busy}
            aria-invalid={error !== null}
            aria-describedby={error ? 'feedback-error feedback-note' : 'feedback-note'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
          />
          {text.length >= COUNT_FROM && (
            <p className="feedback-count small num" aria-live="polite">
              {text.length} / {MAX_FEEDBACK}
            </p>
          )}
          {error && (
            <p id="feedback-error" className="error-text small" role="alert">
              {error}
            </p>
          )}
          <p id="feedback-note" className="muted small">
            We reply to {email ?? 'the address you gave'}. Your charter, play time and browser are sent along.
          </p>
          <div className="actions">
            <button type="submit" className="btn orange" disabled={busy} aria-busy={busy}>
              {busy ? 'Sending…' : 'Send feedback'}
            </button>
            <span className="muted small key-hint">{MAC ? '⌘' : 'Ctrl'}+Enter sends</span>
          </div>
        </form>
      )}
    </Dialog>
  );
}
