import { useEffect, useRef } from 'react';
import { OnlinePanel } from './online/OnlinePanel';
import { session } from './game/session';
import { useGame, type Panel } from './game/store';
import { FeedbackButton, FeedbackDialog } from './site/Feedback';
import { CharterCard } from './ui/CharterCard';
import { Drawer } from './ui/common';
import { Contracts } from './ui/Contracts';
import { ExhibitionPanel } from './ui/Exhibition';
import { Help } from './ui/Help';
import { Inspector } from './ui/Inspector';
import { Inventions } from './ui/Inventions';
import { ConfirmNew, Menu } from './ui/Menu';
import { Notebook } from './ui/Notebook';
import { CursorNotes, HoverInfo, PausedBadge } from './ui/Overlays';
import { PatentOffice } from './ui/PatentOffice';
import { Settings } from './ui/Settings';
import { FloatingTelegrams, TelegramLog, TutorialSlip } from './ui/Telegrams';
import { Title } from './ui/Title';
import { Toolbar } from './ui/Toolbar';
import { TopBar, VisitBanner } from './ui/TopBar';
import { Victory } from './ui/Victory';
import { Warehouse } from './ui/Warehouse';

function PanelView({ panel }: { panel: Panel }) {
  switch (panel) {
    case 'patents':
      return <PatentOffice />;
    case 'notebook':
      return <Notebook />;
    case 'warehouse':
      return <Warehouse />;
    case 'contracts':
      return <Contracts />;
    case 'exhibition':
      return <ExhibitionPanel />;
    case 'telegrams':
      return <TelegramLog />;
    case 'online':
      return (
        <Drawer title="Registry" glyph="globe" wide>
          <OnlinePanel session={session} />
        </Drawer>
      );
    case 'settings':
      return <Settings />;
    case 'help':
      return <Help />;
    case 'menu':
      return <Menu />;
    case 'confirmNew':
      return <ConfirmNew />;
    case 'feedback':
      return <FeedbackDialog />;
  }
}

const TITLE_PANELS: readonly Panel[] = ['online', 'settings', 'help', 'confirmNew', 'feedback'];

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useGame((s) => s.screen);
  const panel = useGame((s) => s.panel);
  const victory = useGame((s) => s.victory);
  const fatal = useGame((s) => s.fatal);
  const selected = useGame((s) => s.selected !== null);
  const signedIn = useGame((s) => s.account === 'in');

  useEffect(() => (canvas.current ? session.attach(canvas.current) : undefined), []);

  // A pointer click leaves no focus on the button, so Space pauses instead of pressing it again.
  // Keyboard activation (detail 0) keeps focus where the player put it.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0 || !(e.target instanceof Element)) return;
      const button = e.target.closest('button');
      const active = document.activeElement;
      // A closed panel hands focus back to its opener; that counts as the same click.
      if (button && active instanceof HTMLButtonElement && (active === button || !button.isConnected)) active.blur();
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, []);

  // The factory's own key handler only listens in game; the title still needs Esc to close its dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (session.store.getState().screen !== 'title') return;
      if (e.key === 'Escape' && session.store.getState().panel) session.openPanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const inGame = screen === 'game';
  const shownPanel = panel && (inGame || TITLE_PANELS.includes(panel)) ? panel : null;
  const drawerOpen = shownPanel !== null && !['settings', 'help', 'menu', 'confirmNew', 'feedback'].includes(shownPanel);

  return (
    <>
      <canvas
        ref={canvas}
        className={`game-canvas${inGame ? '' : ' hidden'}`}
        tabIndex={0}
        aria-label="Factory floor. Keys 1 to 8 choose a building, F1 lists every control."
      />
      {inGame && !fatal && (
        <div className="hud">
          <TopBar />
          <VisitBanner />
          <div className="left-col">
            <CharterCard />
            <TutorialSlip />
            <FloatingTelegrams />
          </div>
          <Inventions />
          {!drawerOpen && selected && <Inspector />}
          <Toolbar />
          <HoverInfo />
          <PausedBadge />
          {/* Dialogs and phone drawers cover it; it stays mounted so closing the feedback dialog gives focus back. */}
          {signedIn && <FeedbackButton />}
        </div>
      )}
      {screen === 'title' && <Title />}
      {shownPanel && <PanelView panel={shownPanel} />}
      {victory && inGame && <Victory />}
      <CursorNotes />
      {fatal && (
        <div className="backdrop">
          <section className="panel dialog" role="alertdialog" aria-labelledby="fatal-title">
            <h2 id="fatal-title">The factory cannot be drawn</h2>
            <p>{fatal}</p>
            <p className="muted small">Pixembly needs WebGL2. Try a current Chrome, Firefox or Safari, or turn on hardware acceleration in your browser settings.</p>
          </section>
        </div>
      )}
    </>
  );
}
