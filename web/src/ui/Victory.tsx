import { useMemo, useRef, useEffect } from 'react';
import { duration, short } from '../game/format';
import { session } from '../game/session';
import { useGame } from '../game/store';
import { ItemName, Money } from './common';
import { Wordmark } from './TopBar';

function Sparkline({ series }: { series: number[] }) {
  if (series.length < 2) return null;
  const max = Math.max(1, ...series);
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * 100},${40 - (Math.max(0, v) / max) * 38}`).join(' ');
  return (
    <figure className="spark-figure">
      <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`Income per minute over the game, peaking at ${short(max)}`}>
        <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="muted small">
        Income per minute over time · peak <Money value={max} />
      </figcaption>
    </figure>
  );
}

export function Victory() {
  const hud = useGame((s) => s.hud);
  const stats = useMemo(() => session.stats(), []);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  if (!hud || !stats) return null;
  return (
    <div className="backdrop victory-backdrop">
      <section className="panel dialog victory" role="dialog" aria-modal="true" aria-labelledby="victory-title">
        <Wordmark big />
        <h2 id="victory-title">The Great Exhibition is yours</h2>
        <p>The jury has spoken, and your works are the marvel of the age.</p>
        <dl className="stats">
          <div>
            <dt>Time at the works</dt>
            <dd className="num">{duration(stats.played_ticks)}</dd>
          </div>
          <div>
            <dt>Money earned</dt>
            <dd>
              <Money value={stats.earned} />
            </dd>
          </div>
          <div>
            <dt>Royalties</dt>
            <dd>
              <Money value={stats.royalties} />
            </dd>
          </div>
          <div>
            <dt>Goods delivered</dt>
            <dd className="num">{short(stats.delivered)}</dd>
          </div>
          <div>
            <dt>Inventions</dt>
            <dd className="num">{short(hud.inventions)}</dd>
          </div>
          <div>
            <dt>Patents</dt>
            <dd className="num">{short(hud.patents)}</dd>
          </div>
          <div className="wide">
            <dt>Finest invention</dt>
            <dd>
              <ItemName i={stats.best_item} size={24} />
            </dd>
          </div>
        </dl>
        <Sparkline series={stats.series} />
        <div className="actions">
          <button ref={button} type="button" className="btn orange big" onClick={() => session.continueEndless()}>
            Continue in endless mode
          </button>
          <button type="button" className="btn metal" onClick={() => session.exportSave()}>
            Export save
          </button>
        </div>
      </section>
    </div>
  );
}
