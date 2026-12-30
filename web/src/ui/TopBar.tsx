import { Kind } from '../core/ids';
import { perMinute, short } from '../game/format';
import { session } from '../game/session';
import { CHARTER_TITLES } from '../game/slots';
import { useGame, type Panel } from '../game/store';
import { DEFAULT_SERVER } from '../online/client';
import { OnlineCount } from '../site/OnlineCount';
import { Bar, Glyph, Money, type GlyphName } from './common';

const LETTERS: [string, 'blue' | 'orange' | 'metal'][] = [
  ['P', 'blue'],
  ['I', 'blue'],
  ['X', 'blue'],
  ['E', 'orange'],
  ['M', 'orange'],
  ['B', 'blue'],
  ['L', 'metal'],
  ['Y', 'orange'],
];

export function Wordmark({ big }: { big?: boolean }) {
  return (
    <span className={`wordmark${big ? ' big' : ''}`} aria-label="Pixembly">
      {LETTERS.map(([l, c], i) => (
        <span key={i} className={`wm-${c}`} aria-hidden="true">
          {l}
        </span>
      ))}
    </span>
  );
}

function NavButton({ panel, glyph, label, badge }: { panel: Panel; glyph: GlyphName; label: string; badge?: number }) {
  const open = useGame((s) => s.panel === panel);
  return (
    <button
      type="button"
      className={`nav-btn${open ? ' on' : ''}`}
      aria-pressed={open}
      aria-label={badge ? `${label}, ${badge} new` : label}
      title={label}
      onClick={() => session.togglePanel(panel)}
    >
      <Glyph name={glyph} />
      <span className="nav-label">{label}</span>
      {badge ? <span className="badge num">{badge > 99 ? '99+' : badge}</span> : null}
    </button>
  );
}

export function TopBar() {
  const hud = useGame((s) => s.hud);
  const speed = useGame((s) => s.speed);
  const paused = useGame((s) => s.paused);
  const unread = useGame((s) => s.unread);
  const canUndo = useGame((s) => s.canUndo);
  const charterOpen = useGame((s) => s.charterOpen);
  const hallOpen = useGame((s) => s.kinds.some((k) => k.kind === Kind.hall && k.unlocked));
  const visiting = useGame((s) => s.visiting);
  const online = useGame((s) => (s.settings.server || DEFAULT_SERVER) !== '');
  const signedIn = useGame((s) => s.account === 'in');
  if (!hud) return null;
  const endless = hud.charter > 8;

  return (
    <header className="topbar panel">
      <Wordmark />
      {visiting ? (
        <div className="stat visit-stat" title={`You are looking round ${visiting}. Its money and charter are not yours.`}>
          <Glyph name="globe" />
          <span className="visit-name">{visiting}</span>
          <span className="stat-label">visiting</span>
        </div>
      ) : (
        <>
          <div className="stat money-stat" title="Money and income per minute">
            <Money value={hud.money} />
            <span className={`income num ${hud.incomePerMinute >= 0 ? 'up' : 'down'}`}>{perMinute(hud.incomePerMinute)}</span>
          </div>
          <button type="button" className="stat stat-btn" title="Inventions: open the notebook (N)" onClick={() => session.togglePanel('notebook')} aria-label={`${hud.inventions} invention${hud.inventions === 1 ? '' : 's'}. Open the notebook`}>
            <Glyph name="star" />
            <span className="num">{short(hud.inventions)}</span>
            <span className="stat-label">{hud.inventions === 1 ? 'invention' : 'inventions'}</span>
          </button>
          <button type="button" className="stat stat-btn" title="Patents: open the Patent Office (P)" onClick={() => session.togglePanel('patents')} aria-label={`${hud.patents} patent${hud.patents === 1 ? '' : 's'}, ${hud.patentable} can be filed. Open the Patent Office`}>
            <Glyph name="stamp" />
            <span className="num">{short(hud.patents)}</span>
            <span className="stat-label">{hud.patents === 1 ? 'patent' : 'patents'}</span>
            {hud.patentable > 0 && <span className="badge num">{hud.patentable}</span>}
          </button>
          <button
            type="button"
            className="charter-stat stat-btn"
            aria-expanded={charterOpen}
            aria-label={endless ? 'Endless mode' : `Charter ${hud.charter}, ${Math.round(hud.charterProgress * 100)}% done. Show the charter card`}
            onClick={() => session.store.setState({ charterOpen: !charterOpen })}
          >
            <span className="charter-name">{endless ? 'Endless works' : `${hud.charter}. ${CHARTER_TITLES[hud.charter - 1] ?? ''}`}</span>
            {!endless && <Bar value={hud.charterProgress} label="Charter progress" tone="orange" />}
          </button>
        </>
      )}

      <div className="speed" role="group" aria-label="Game speed">
        <button type="button" className={`speed-btn${paused ? ' on' : ''}`} aria-pressed={paused} aria-label={paused ? 'Resume (Space)' : 'Pause (Space)'} onClick={() => session.togglePause()}>
          <Glyph name={paused ? 'play' : 'pause'} size={12} />
        </button>
        {([1, 2, 4] as const).map((s) => (
          <button key={s} type="button" className={`speed-btn num${!paused && speed === s ? ' on' : ''}`} aria-pressed={!paused && speed === s} aria-label={`Speed ${s}x`} onClick={() => session.setSpeed(s)}>
            {s}x
          </button>
        ))}
      </div>

      {signedIn && <OnlineCount />}

      <nav className="nav" aria-label="Panels">
        <NavButton panel="warehouse" glyph="crate" label="Warehouse" />
        <NavButton panel="contracts" glyph="contract" label="Contracts" />
        {hallOpen && <NavButton panel="exhibition" glyph="trophy" label="Exhibition" />}
        <NavButton panel="telegrams" glyph="mail" label="Telegrams" badge={unread} />
        {online && !visiting && <NavButton panel="online" glyph="globe" label="Visit" />}
        <button type="button" className="nav-btn" disabled={!canUndo} aria-label="Undo last build (Ctrl+Z)" title="Undo last build (Ctrl+Z)" onClick={() => session.undo()}>
          <Glyph name="undo" />
          <span className="nav-label">Undo</span>
        </button>
        <NavButton panel="menu" glyph="menu" label="Menu" />
      </nav>
    </header>
  );
}

export function VisitBanner() {
  const visiting = useGame((s) => s.visiting);
  if (!visiting) return null;
  return (
    <div className="visit-banner panel" role="status">
      <span>
        Visiting <strong>{visiting}</strong>. Look around; building is off.
      </span>
      <button type="button" className="btn orange" onClick={() => session.leaveVisit()}>
        Return to my factory
      </button>
    </div>
  );
}
