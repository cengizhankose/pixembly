import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { ItemInfo } from '../core/core';
import { NONE, type Kind } from '../core/ids';
import { itemIcon, kindIcon } from '../render';
import { short } from '../game/format';
import { session } from '../game/session';
import { KIND_NAME } from '../game/slots';
import { useGame } from '../game/store';

/** One pixel icon family for the interface chrome, 7 px tall, drawn in the text colour. */
const GLYPHS = {
  close: ['x.....x', '.x...x.', '..x.x..', '...x...', '..x.x..', '.x...x.', 'x.....x'],
  pause: ['.xx.xx.', '.xx.xx.', '.xx.xx.', '.xx.xx.', '.xx.xx.', '.xx.xx.', '.xx.xx.'],
  play: ['.x.....', '.xx....', '.xxx...', '.xxxx..', '.xxx...', '.xx....', '.x.....'],
  menu: ['xxxxxxx', 'xxxxxxx', '.......', 'xxxxxxx', 'xxxxxxx', '.......', 'xxxxxxx'],
  undo: ['..x....', '.xx....', 'xxxxxx.', '.xx...x', '..x...x', '......x', '..xxxx.'],
  lock: ['..xxx..', '.x...x.', '.x...x.', 'xxxxxxx', 'xxx.xxx', 'xxx.xxx', 'xxxxxxx'],
  /** Envelope, wider than tall, with a V flap: never to be mistaken for the square crate. */
  mail: ['.......', 'xxxxxxx', 'xx...xx', 'x.x.x.x', 'x..x..x', 'x.....x', 'xxxxxxx'],
  book: ['xxx.xxx', 'x.x.x.x', 'x.xxx.x', 'x.x.x.x', 'x.xxx.x', 'x.x.x.x', 'xxxxxxx'],
  stamp: ['..xxx..', '..xxx..', '...x...', '...x...', 'xxxxxxx', 'xxxxxxx', '.x...x.'],
  crate: ['xxxxxxx', 'xx...xx', 'x.x.x.x', 'x..x..x', 'x.x.x.x', 'xx...xx', 'xxxxxxx'],
  scroll: ['.xxxxx.', 'x.....x', '.x.xx.x', '.x....x', '.x.xx.x', '.x....x', '..xxxxx'],
  /** A written sheet with a wax seal: contracts, apart from the charter scroll and the crate. */
  contract: ['xxxxxx.', 'x....x.', 'x.xx.x.', 'x....x.', 'x.x.xxx', 'x...xxx', 'xxxx.x.'],
  trophy: ['xxxxxxx', 'xxxxxxx', '.xxxxx.', '..xxx..', '...x...', '..xxx..', '.xxxxx.'],
  gear: ['.x.x.x.', 'xxxxxxx', '.xx.xx.', 'xx...xx', '.xx.xx.', 'xxxxxxx', '.x.x.x.'],
  help: ['.xxxxx.', 'xx...xx', '.....xx', '...xxx.', '...xx..', '.......', '...xx..'],
  globe: ['..xxx..', '.x.x.x.', 'xxxxxxx', 'x..x..x', 'xxxxxxx', '.x.x.x.', '..xxx..'],
  rotate: ['..xxx.x', '.x...xx', 'x...xxx', 'x......', 'x.....x', '.x...x.', '..xxx..'],
  trash: ['..xxx..', 'xxxxxxx', '.x.x.x.', '.x.x.x.', '.x.x.x.', '.x.x.x.', '..xxx..'],
  up: ['...x...', '..xxx..', '.xxxxx.', 'xxxxxxx', '...x...', '...x...', '...x...'],
  down: ['...x...', '...x...', '...x...', 'xxxxxxx', '.xxxxx.', '..xxx..', '...x...'],
  star: ['...x...', '...x...', 'xxxxxxx', '.xxxxx.', '..xxx..', '.xx.xx.', 'x.....x'],
  search: ['.xxx...', 'x...x..', 'x...x..', 'x...x..', '.xxxx..', '....xx.', '.....xx'],
  box: ['.xxxxx.', 'x.....x', 'xxxxxxx', 'x..x..x', 'x..x..x', 'x.....x', 'xxxxxxx'],
  /** A speech balloon with three dots and a tail: feedback. */
  speech: ['xxxxxxx', 'x.....x', 'x.x.x.x', 'x.....x', 'xxxxxxx', '.xx....', '.x.....'],
} as const;
export type GlyphName = keyof typeof GLYPHS;

const glyphPaths = new Map<GlyphName, string>();

export function Glyph({ name, size = 14 }: { name: GlyphName; size?: number }) {
  let d = glyphPaths.get(name);
  if (!d) {
    d = GLYPHS[name]
      .flatMap((row, y) => [...row].map((c, x) => (c === 'x' ? `M${x} ${y}h1v1h-1z` : '')))
      .join('');
    glyphPaths.set(name, d);
  }
  return (
    <svg className="glyph" viewBox="0 0 7 7" width={size} height={size} aria-hidden="true" shapeRendering="crispEdges">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

export function Coin() {
  return <span className="coin" aria-hidden="true" />;
}

export function Money({ value, label }: { value: number; label?: string }) {
  return (
    <span className="money num" aria-label={`${label ? `${label} ` : ''}${Math.round(value)} pounds`}>
      <Coin />
      {short(value)}
    </span>
  );
}

export function ItemIcon({ item, size = 28 }: { item: ItemInfo | null; size?: number }) {
  if (!item) return <span className="icon-blank" style={{ width: size, height: size }} aria-hidden="true" />;
  return <img className="pix" src={itemIcon(item.shape, item.colors)} width={size} height={size} alt="" aria-hidden="true" />;
}

export function KindIcon({ kind, size = 32 }: { kind: Kind; size?: number }) {
  return <img className="pix" src={kindIcon(kind)} width={size} height={size} alt="" aria-hidden="true" />;
}

/** Item icon plus name; `i` is a catalog index. */
export function ItemName({ i, size = 20 }: { i: number; size?: number }) {
  useGame((s) => s.slowRev);
  const info = i === NONE ? null : session.item(i);
  return (
    <span className="item-name">
      <ItemIcon item={info} size={size} />
      <span>{info?.name ?? 'Nothing'}</span>
    </span>
  );
}

/** "Furnace: Iron Ore → Iron Ingot" */
export function recipeText(info: ItemInfo): string {
  if (info.raw) return 'Dug from a deposit by an Extractor';
  const a = session.item(info.a)?.name ?? '?';
  const b = info.b === NONE || info.b < 0 ? null : (session.item(info.b)?.name ?? '?');
  const machine = KIND_NAME[info.machine as Kind] ?? 'A machine';
  return `${machine}: ${a}${b ? ` + ${b}` : ''} → ${info.name}`;
}

export function Bar({ value, label, tone = 'blue' }: { value: number; label: string; tone?: 'blue' | 'orange' | 'metal' }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={`bar bar-${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <div className="bar-fill" style={{ transform: `scaleX(${v})` }} />
    </div>
  );
}

export function CloseButton({ label }: { label: string }) {
  return (
    <button type="button" className="icon-btn" aria-label={`Close ${label}`} onClick={() => session.openPanel(null)}>
      <Glyph name="close" size={12} />
    </button>
  );
}

/**
 * Focus the panel itself when it opens, so Tab walks into it and Esc closes it; give focus back when it
 * closes. Never a control inside: a search field would swallow the opening key and every shortcut after it.
 */
function useFocusOnOpen(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, [ref]);
}

/** Right-hand drawer: the factory stays visible and playable beside it. */
export function Drawer({ title, glyph, children, wide }: { title: string; glyph: GlyphName; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useFocusOnOpen(ref);
  return (
    <aside ref={ref} className={`panel drawer${wide ? ' wide' : ''}`} role="dialog" aria-label={title} tabIndex={-1}>
      <header className="panel-head">
        <h2>
          <Glyph name={glyph} />
          {title}
        </h2>
        <CloseButton label={title} />
      </header>
      <div className="panel-body">{children}</div>
    </aside>
  );
}

/** Centred dialog over a dimmed factory. */
export function Dialog({ title, children, onClose, closeLabel }: { title: string; children: ReactNode; onClose?: () => void; closeLabel?: string }) {
  const ref = useRef<HTMLElement>(null);
  useFocusOnOpen(ref);
  return (
    <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && (onClose ?? (() => session.openPanel(null)))()}>
      <section ref={ref} className="panel dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="panel-head">
          <h2>{title}</h2>
          {onClose ? (
            <button type="button" className="icon-btn" aria-label={closeLabel ?? `Close ${title}`} onClick={onClose}>
              <Glyph name="close" size={12} />
            </button>
          ) : (
            <CloseButton label={title} />
          )}
        </header>
        <div className="panel-body">{children}</div>
      </section>
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      <p className="muted">{text}</p>
      {action}
    </div>
  );
}
