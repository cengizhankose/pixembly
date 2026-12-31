import { useLayoutEffect, useRef, useState } from 'react';
import type { KindInfo } from '../core/core';
import { Kind, NONE } from '../core/ids';
import { short } from '../game/format';
import { session } from '../game/session';
import { DIR_NAME, KIND_NAME, SLOTS, isPath, unlockLabel, UNLOCKED_BY } from '../game/slots';
import { useGame } from '../game/store';
import { Coin, Glyph, KindIcon } from './common';

function info(kinds: readonly KindInfo[], k: Kind): KindInfo | undefined {
  return kinds.find((i) => i.kind === k);
}

function Cost({ k }: { k: KindInfo | undefined }) {
  if (!k) return null;
  if (k.crated > 0) return <span className="tool-cost free num">free</span>;
  return (
    <span className="tool-cost num">
      <Coin />
      {short(k.cost)}
    </span>
  );
}

/** One variant in the slim row: an icon; the chosen one adds its name and price, locked ones a lock. */
function Variant({ kind, kinds, active, fresh }: { kind: Kind; kinds: readonly KindInfo[]; active: boolean; fresh: boolean }) {
  const k = info(kinds, kind);
  const locked = !k?.unlocked;
  const price = !k ? '' : k.crated > 0 ? ', free from a crate' : `, ${short(k.cost)} pounds`;
  const label = locked ? `${KIND_NAME[kind]}: unlocks with ${unlockLabel(kind)}` : `${KIND_NAME[kind]}${price}${fresh ? ', new' : ''}`;
  return (
    <button
      type="button"
      className={`variant${active ? ' active' : ''}${locked ? ' locked' : ''}`}
      aria-pressed={active}
      aria-disabled={locked}
      aria-label={label}
      title={label}
      onClick={() => session.chooseKind(kind)}
    >
      <KindIcon kind={kind} size={32} />
      {fresh && <span className="new-dot" aria-hidden="true" />}
      {locked && (
        <span className="variant-lock">
          <Glyph name="lock" size={10} />
        </span>
      )}
      {active && !locked && (
        <span className="variant-text">
          <span className="tool-name">{KIND_NAME[kind]}</span>
          <Cost k={k} />
        </span>
      )}
      {k && k.crated > 0 && (
        <span className="crate-badge num" aria-hidden="true">
          {k.crated}
        </span>
      )}
    </button>
  );
}

export function Toolbar() {
  const tool = useGame((s) => s.tool);
  const dir = useGame((s) => s.facing ?? s.dir);
  const memory = useGame((s) => s.slotMemory);
  const kinds = useGame((s) => s.kinds);
  const tutorialSlot = useGame((s) => s.tutorial?.slot ?? null);
  const tutorialOn = useGame((s) => s.tutorial !== null);
  const visiting = useGame((s) => s.visiting);
  const fresh = useGame((s) => s.fresh);
  // The extractor names the deposit under the cursor, so ore can be told apart without hovering elsewhere.
  const deposit = useGame((s) => (s.tool === Kind.extractor && s.hover ? s.hover.deposit : null));

  const activeSlot = tool === null ? -1 : SLOTS.findIndex((s) => s.includes(tool));
  const flyout = activeSlot >= 0 && SLOTS[activeSlot]!.length > 1 ? SLOTS[activeSlot]! : null;
  const toolInfo = tool === null ? undefined : info(kinds, tool);
  const canCycle = flyout !== null && flyout.filter((k) => info(kinds, k)?.unlocked).length > 1;

  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const slotButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);

  // The row sits on the toolbar's top edge, centred over its slot and kept inside the toolbar's width.
  useLayoutEffect(() => {
    const w = wrap.current;
    const b = bar.current;
    const r = row.current;
    const button = slotButtons.current[activeSlot];
    if (!w || !b || !r || !button || !flyout) return setPlace(null);
    const measure = () => {
      const box = w.getBoundingClientRect();
      const slot = button.getBoundingClientRect();
      const centre = slot.left - box.left + slot.width / 2;
      const left = Math.max(0, Math.min(centre - r.offsetWidth / 2, box.width - r.offsetWidth));
      setPlace({ left, bottom: b.offsetHeight - 3 });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(w);
    watch.observe(r);
    b.addEventListener('scroll', measure, { passive: true });
    return () => {
      watch.disconnect();
      b.removeEventListener('scroll', measure);
    };
  }, [activeSlot, flyout]);

  if (visiting) return null;

  return (
    <div ref={wrap} className={`toolbar-wrap${flyout ? ' has-flyout' : ''}`}>
      {flyout && (
        <div
          ref={row}
          className="flyout"
          role="group"
          aria-label={`Slot ${activeSlot + 1} variants`}
          style={place ? { left: place.left, bottom: place.bottom } : { visibility: 'hidden' }}
        >
          {flyout.map((k) => (
            <Variant key={k} kind={k} kinds={kinds} active={k === tool} fresh={fresh.includes(k)} />
          ))}
        </div>
      )}
      {(tool !== null || tutorialOn) && (
        <div className="tool-hint" aria-live="polite">
          {tool === null ? (
            <>
              <span className="key-hint">Pick a building with 1–8. Click a building to inspect it.</span>
              <span className="touch-hint">Tap a building to inspect it.</span>
            </>
          ) : (
            <>
              <span>
                <strong>{KIND_NAME[tool]}</strong> facing {DIR_NAME[dir]}
                {deposit !== null && (deposit >= 0 ? <> · on <strong>{session.item(deposit)?.name ?? 'a deposit'}</strong></> : ' · no deposit here')}
                {isPath(tool) ? ' · drag to lay a line' : ''}
                {toolInfo && toolInfo.needs_item !== NONE ? ` · uses one ${session.item(toolInfo.needs_item)?.name ?? 'item'}` : ''}
                {canCycle && <span className="key-hint"> · {activeSlot + 1} again for the next</span>}
              </span>
              <button type="button" className="btn metal tiny" aria-label="Rotate (R)" onClick={() => session.rotateTool(false)}>
                <Glyph name="rotate" size={10} /> Rotate
              </button>
              <button type="button" className="btn metal tiny" aria-label="Put the tool away (Esc)" onClick={() => session.setTool(null)}>
                Done
              </button>
            </>
          )}
        </div>
      )}
      <div ref={bar} className="toolbar panel" role="toolbar" aria-label="Buildings">
        {SLOTS.map((slot, i) => {
          const remembered = tool !== null && slot.includes(tool) ? tool : memory[i]!;
          const shown = info(kinds, remembered)?.unlocked ? remembered : (slot.find((k) => info(kinds, k)?.unlocked) ?? slot[0]!);
          const k = info(kinds, shown);
          const locked = !k?.unlocked;
          const active = i === activeSlot;
          const crated = slot.reduce((n, kind) => n + (info(kinds, kind)?.crated ?? 0), 0);
          const isNew = slot.some((kind) => fresh.includes(kind));
          return (
            <button
              key={i}
              ref={(el) => {
                slotButtons.current[i] = el;
              }}
              type="button"
              className={`tool${active ? ' active' : ''}${locked ? ' locked' : ''}${tutorialSlot === i ? ' guide' : ''}`}
              aria-pressed={active}
              aria-label={`${i + 1}: ${KIND_NAME[shown]}${locked ? `, locked: unlocks with ${unlockLabel(shown)}` : ''}${slot.length > 1 ? `, ${slot.length} variants` : ''}${isNew ? ', something new' : ''}`}
              title={locked ? `Unlocks with ${unlockLabel(shown)}` : KIND_NAME[shown]}
              onClick={() => session.pressSlot(i)}
            >
              <span className="hotkey num">{i + 1}</span>
              {isNew && <span className="new-dot" aria-hidden="true" />}
              {slot.length > 1 && (
                <span className="dots" aria-hidden="true">
                  {slot.map((v) => (
                    <i key={v} className={v === shown ? 'on' : info(kinds, v)?.unlocked ? '' : 'off'} />
                  ))}
                </span>
              )}
              <KindIcon kind={shown} size={32} />
              <span className="tool-name">{KIND_NAME[shown]}</span>
              {locked ? (
                <span className="tool-lock">
                  <Glyph name="lock" size={10} />
                  <span className="lock-word">Charter </span>
                  <span className="num">{UNLOCKED_BY[shown]}</span>
                </span>
              ) : (
                <Cost k={k} />
              )}
              {crated > 0 && (
                <span className="crate-badge num" aria-hidden="true">
                  {crated}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
