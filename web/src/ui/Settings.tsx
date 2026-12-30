import { useRef, useState, type ChangeEvent } from 'react';
import { session } from '../game/session';
import { useGame, type Settings as S } from '../game/store';
import { DEFAULT_SERVER } from '../online/client';
import { readable } from '../site/client';
import { Dialog } from './common';

function Volume({ id, label, k }: { id: string; label: string; k: 'master' | 'music' | 'effects' }) {
  const v = useGame((s) => s.settings[k]);
  return (
    <div className="field-row">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={0} max={100} step={5} value={Math.round(v * 100)} onChange={(e) => session.updateSettings({ [k]: Number(e.target.value) / 100 } as Partial<S>)} />
      <span className="num">{Math.round(v * 100)}%</span>
    </div>
  );
}

/** Public site only: the address this browser plays under, and a way to swap it. */
function Account() {
  const email = useGame((s) => s.email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    setBusy(true);
    setError(null);
    try {
      await session.leave();
    } catch (e) {
      setError(readable(e));
      setBusy(false);
    }
  };

  return (
    <fieldset>
      <legend>Your email</legend>
      <div className="email-row">
        <span className="email-address">{email}</span>
        <button type="button" className="btn metal tiny" disabled={busy} aria-busy={busy} onClick={() => void leave()}>
          {busy ? 'Saving and leaving…' : 'Use another address'}
        </button>
      </div>
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Public site only: the play history choice, saved as soon as it changes. */
function Sharing() {
  const track = useGame((s) => s.track);
  /** The box as clicked while it saves; the stored choice again after. */
  const [want, setWant] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const busy = want !== null;

  const change = async (on: boolean) => {
    if (busy) return;
    setWant(on);
    setError(null);
    setSaved(false);
    try {
      await session.setConsent(on);
      setSaved(true);
    } catch (e) {
      setError(`Not saved. ${readable(e)}`);
    }
    setWant(null);
  };

  return (
    <fieldset className="sharing">
      <legend>Sharing</legend>
      <div className="check-row">
        <label className="check">
          <input type="checkbox" checked={want ?? track === true} aria-busy={busy} aria-describedby="sharing-why" onChange={(e) => void change(e.target.checked)} />
          Share how I play
        </label>
        {busy && (
          <span className="muted small" role="status">
            Saving…
          </span>
        )}
      </div>
      <p id="sharing-why" className="muted small">
        Keeps your visits, play time, charters, inventions, patents, panels opened, browser and screen size with your
        email, for up to 180 days. Switching it off deletes what was kept.
      </p>
      {saved && (
        <p className="muted small" role="status">
          Saved.
        </p>
      )}
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function Settings() {
  const s = useGame((st) => st.settings);
  const saveError = useGame((st) => st.saveError);
  const lastSave = useGame((st) => st.lastSave);
  const signedIn = useGame((st) => st.account === 'in');
  const [server, setServer] = useState(s.server);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    setImportError(await session.importSave(f));
    setBusy(false);
  };

  return (
    <Dialog title="Settings">
      <fieldset>
        <legend>Sound</legend>
        <Volume id="vol-master" label="Master" k="master" />
        <Volume id="vol-music" label="Music" k="music" />
        <Volume id="vol-effects" label="Effects" k="effects" />
        <label className="check">
          <input type="checkbox" checked={s.musicOn} onChange={(e) => session.updateSettings({ musicOn: e.target.checked })} />
          Play music
        </label>
      </fieldset>

      <fieldset>
        <legend>Motion</legend>
        <label className="check">
          <input type="checkbox" checked={s.reducedMotion} onChange={(e) => session.updateSettings({ reducedMotion: e.target.checked })} />
          Reduce motion
        </label>
        <p className="muted small">Calms smoke, sparks, camera easing and sliding cards. Follows your system setting the first time.</p>
      </fieldset>

      <fieldset>
        <legend>Saves</legend>
        <p className="muted small">
          The factory saves itself every 10 seconds, on each invention and when you leave the tab.
          {lastSave ? ` Last saved at ${new Date(lastSave).toLocaleTimeString()}.` : ''}
        </p>
        {saveError && (
          <p className="error-text" role="alert">
            {saveError}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn metal" onClick={() => void session.exportSave()}>
            Export save file
          </button>
          <button type="button" className="btn metal" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? 'Importing…' : 'Import save file'}
          </button>
          <input ref={file} type="file" accept=".pixembly,application/octet-stream" hidden onChange={(e) => void onFile(e)} />
        </div>
        <p className="muted small">Importing replaces the factory you have open.</p>
        {importError && (
          <p className="error-text" role="alert">
            {importError}. Choose a file exported from Pixembly.
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>Online registry</legend>
        <label htmlFor="server" className="field-label">
          Server address
        </label>
        <div className="field-row">
          <input
            id="server"
            className="field"
            type="url"
            inputMode="url"
            placeholder={DEFAULT_SERVER || 'https://'}
            value={server}
            onChange={(e) => setServer(e.target.value)}
            onBlur={() => session.updateSettings({ server })}
            onKeyDown={(e) => e.key === 'Enter' && session.updateSettings({ server })}
          />
        </div>
        <p className="muted small">Optional. Used for world-first patents, visits and trades. The game never needs it.</p>
      </fieldset>

      {signedIn && <Sharing />}
      {signedIn && <Account />}
    </Dialog>
  );
}
