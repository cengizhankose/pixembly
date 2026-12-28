import { session } from '../game/session';
import { KIND_NAME } from '../game/slots';
import { useGame } from '../game/store';
import { ItemName } from './common';

/** Errors and confirmations appear where the player is looking, never as a dialog. */
export function CursorNotes() {
  const notes = useGame((s) => s.notes);
  return (
    <div className="notes" role="status" aria-live="assertive">
      {notes.map((n) => (
        <p
          key={n.id}
          className={`note note-${n.tone}`}
          style={{
            left: Math.min(Math.max(8, n.x + 14), window.innerWidth - 248),
            top: Math.min(Math.max(8, n.y + 14), window.innerHeight - 48),
          }}
        >
          {n.text}
        </p>
      ))}
    </div>
  );
}

export function HoverInfo() {
  const hover = useGame((s) => s.hover);
  useGame((s) => s.rev);
  if (!hover) return null;
  const b = session.buildingAt(hover.x, hover.y);
  if (!b && hover.deposit < 0) return null;
  return (
    <div className="hover-info panel" aria-hidden="true">
      <span className="num muted">
        {hover.x},{hover.y}
      </span>
      {hover.deposit >= 0 && <ItemName i={hover.deposit} size={16} />}
      {b && <span>{KIND_NAME[b.kind]}</span>}
    </div>
  );
}

export function PausedBadge() {
  const paused = useGame((s) => s.paused);
  if (!paused) return null;
  return (
    <button type="button" className="paused-badge" onClick={() => session.togglePause()}>
      Paused · press Space to resume
    </button>
  );
}
