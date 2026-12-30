import { useEffect, useState } from 'react';
import { short } from '../game/format';
import { session } from '../game/session';
import { getOnline, SiteError } from './client';

const EVERY_MS = 45_000;

/** Public site: how many players have a factory on screen now. One missed answer keeps the last number, a second hides it. */
export function OnlineCount() {
  const [online, setOnline] = useState<number | null>(null);

  useEffect(() => {
    let missed = 0;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      getOnline().then(
        (n) => {
          missed = 0;
          setOnline(n);
        },
        (e: unknown) => {
          if (e instanceof SiteError && e.status === 401) session.signedOut();
          else if (++missed > 1) setOnline(null);
        },
      );
    };
    ask();
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, []);

  if (online === null) return null;
  return (
    <div className="stat online-stat" title="Players online now, you included">
      <span className="num">{short(online)}</span>
      <span className="sr-only">{online === 1 ? 'player online' : 'players online'}</span>
      <span className="stat-label" aria-hidden="true">
        online
      </span>
    </div>
  );
}
