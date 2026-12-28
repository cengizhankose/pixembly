import { session } from '../game/session';
import { useGame } from '../game/store';
import { Dialog } from './common';

export function Menu() {
  const lastSave = useGame((s) => s.lastSave);
  const saveError = useGame((s) => s.saveError);
  const visiting = useGame((s) => s.visiting);
  return (
    <Dialog title="Menu">
      <div className="menu-list">
        <button type="button" className="btn orange big" onClick={() => session.openPanel(null)}>
          Back to the factory
        </button>
        {!visiting && (
          <button
            type="button"
            className="btn metal"
            onClick={() => {
              session.saveNow();
              session.note('Saved', 'info');
            }}
          >
            Save now
          </button>
        )}
        <button type="button" className="btn metal" onClick={() => session.openPanel('settings')}>
          Settings
        </button>
        <button type="button" className="btn metal" onClick={() => session.openPanel('help')}>
          Controls
        </button>
        <button type="button" className="btn metal" onClick={() => session.quitToTitle()}>
          Save and quit to title
        </button>
      </div>
      {saveError ? (
        <p className="error-text" role="alert">
          {saveError}
        </p>
      ) : (
        lastSave && <p className="muted small">Last saved at {new Date(lastSave).toLocaleTimeString()}.</p>
      )}
    </Dialog>
  );
}

export function ConfirmNew() {
  return (
    <Dialog title="Start a new factory?">
      <p>This replaces your saved factory. The old one stays as a fallback only until the next autosaves.</p>
      <p className="muted small">Export it first if you want to keep it.</p>
      <div className="actions">
        <button type="button" data-confirm-new className="btn orange" onClick={() => session.confirmNewFactory()}>
          Start a new factory
        </button>
        <button type="button" className="btn metal" onClick={() => void session.exportSave()}>
          Export current save
        </button>
        <button type="button" className="btn metal" onClick={() => session.openPanel(null)}>
          Keep my factory
        </button>
      </div>
    </Dialog>
  );
}
