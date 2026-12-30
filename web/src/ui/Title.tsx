import { useEffect, useRef, useState } from 'react';
import { mountTitle } from '../render';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { DEFAULT_SERVER } from '../online/client';
import { Ask } from '../site/Ask';
import { FeedbackButton } from '../site/Feedback';
import { Gate } from '../site/Gate';

export function Title() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const logoArea = useRef<HTMLDivElement>(null);
  const reduced = useGame((s) => s.settings.reducedMotion);
  const core = useGame((s) => s.core);
  const coreError = useGame((s) => s.coreError);
  const hasSave = useGame((s) => s.hasSave);
  const saveError = useGame((s) => s.saveError);
  const account = useGame((s) => s.account);
  const accountError = useGame((s) => s.accountError);
  const menu = useRef<HTMLDivElement>(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!canvas.current || !logoArea.current) return;
    try {
      return mountTitle(canvas.current, { reducedMotion: reduced, area: logoArea.current });
    } catch {
      // The menu works without the animated logo.
      return undefined;
    }
  }, [reduced]);

  // Straight from the gate to the menu, with the keyboard on Continue or New factory (or the engine retry).
  useEffect(() => {
    const m = menu.current;
    if (!joined || account !== 'in' || !m) return;
    (m.querySelector<HTMLButtonElement>('.title-error button') ?? m.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
  }, [joined, account]);

  const online = useGame((s) => (s.settings.server || DEFAULT_SERVER) !== '');
  const ready = core === 'ready';
  return (
    <main className="title" aria-labelledby="title-heading">
      <canvas ref={canvas} className="title-canvas" aria-hidden="true" />
      <div ref={logoArea} className="title-logo">
        <h1 id="title-heading" className="sr-only">
          Pixembly
        </h1>
      </div>
      <div ref={menu} className="title-menu panel">
        {account === 'checking' && (
          <p className="muted small" role="status">
            Warming the boilers…
          </p>
        )}
        {account === 'out' && <Gate onJoined={() => setJoined(true)} />}
        {account === 'unreachable' && (
          <div className="title-error" role="alert">
            <p>{accountError}</p>
            <button type="button" className="btn blue" onClick={() => void session.checkPlayer()}>
              Try again
            </button>
          </div>
        )}
        {(account === 'off' || account === 'in') && (
          <>
            {hasSave && (
              <button type="button" className="btn orange big" disabled={!ready} onClick={() => void session.continueGame()}>
                Continue factory
              </button>
            )}
            <button type="button" data-new-factory className={`btn ${hasSave ? 'blue' : 'orange'} big`} disabled={!ready} onClick={() => session.newFactory()}>
              New factory
            </button>
            {online && (
              <button type="button" className="btn metal" disabled={!ready} onClick={() => session.openPanel('online')}>
                Visit other factories
              </button>
            )}
            <button type="button" className="btn metal" onClick={() => session.openPanel('settings')}>
              Settings
            </button>
            {core === 'loading' && (
              <p className="muted small" role="status">
                Warming the boilers…
              </p>
            )}
            {core === 'error' && (
              <div className="title-error" role="alert">
                <p>{coreError ?? 'The game engine could not load.'} Check your connection, then try again.</p>
                <button type="button" className="btn blue" onClick={() => void session.loadModule()}>
                  Load the engine again
                </button>
              </div>
            )}
            {saveError && (
              <p className="title-error" role="alert">
                {saveError}
              </p>
            )}
            {account === 'in' && <FeedbackButton inMenu />}
          </>
        )}
      </div>
      {account === 'in' && <Ask />}
      <p className="title-foot muted">Press F1 in the factory for every control.</p>
    </main>
  );
}
