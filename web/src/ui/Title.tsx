import { useEffect, useRef } from 'react';
import { mountTitle } from '../render';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { DEFAULT_SERVER } from '../online/client';

export function Title() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const logoArea = useRef<HTMLDivElement>(null);
  const reduced = useGame((s) => s.settings.reducedMotion);
  const core = useGame((s) => s.core);
  const coreError = useGame((s) => s.coreError);
  const hasSave = useGame((s) => s.hasSave);
  const saveError = useGame((s) => s.saveError);

  useEffect(() => {
    if (!canvas.current || !logoArea.current) return;
    try {
      return mountTitle(canvas.current, { reducedMotion: reduced, area: logoArea.current });
    } catch {
      // The menu works without the animated logo.
      return undefined;
    }
  }, [reduced]);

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
      <div className="title-menu panel">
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
      </div>
      <p className="title-foot muted">Press F1 in the factory for every control.</p>
    </main>
  );
}
