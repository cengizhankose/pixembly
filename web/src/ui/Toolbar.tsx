import type { KindInfo } from '../core/core';
import { NONE, type Kind } from '../core/ids';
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

function Variant({ kind, kinds, active }: { kind: Kind; kinds: readonly KindInfo[]; active: boolean }) {
  const k = info(kinds, kind);
  const locked = !k?.unlocked;
  return (
    <button
      type="button"
      className={`variant${active ? ' active' : ''}${locked ? ' locked' : ''}`}
      aria-pressed={active}
      aria-disabled={locked}
      aria-label={locked ? `${KIND_NAME[kind]}, locked: unlocks with ${unlockLabel(kind)}` : KIND_NAME[kind]}
      onClick={() => session.chooseKind(kind)}
    >
      <KindIcon kind={kind} size={32} />
      <span className="tool-name">{KIND_NAME[kind]}</span>
      {locked ? (
        <span className="tool-lock">
          <Glyph name="lock" size={10} />
          Charter {UNLOCKED_BY[kind]}
        </span>
      ) : (
        <Cost k={k} />
      )}
      {k && k.crated > 0 && <span className="crate-badge num" aria-label={`${k.crated} in crates`}>{k.crated}</span>}
    </button>
  );
}

export function Toolbar() {
  const tool = useGame((s) => s.tool);
  const dir = useGame((s) => s.dir);
  const memory = useGame((s) => s.slotMemory);
  const kinds = useGame((s) => s.kinds);
  const tutorialSlot = useGame((s) => s.tutorial?.slot ?? null);
  const visiting = useGame((s) => s.visiting);
  if (visiting) return null;

  const activeSlot = tool === null ? -1 : SLOTS.findIndex((s) => s.includes(tool));
  const flyout = activeSlot >= 0 && SLOTS[activeSlot]!.length > 1 ? SLOTS[activeSlot]! : null;
  const toolInfo = tool === null ? undefined : info(kinds, tool);

  return (
    <div className="toolbar-wrap">
      {flyout && (
        <div className="flyout panel" role="group" aria-label="Variants">
          <div className="flyout-row">
            {flyout.map((k) => (
              <Variant key={k} kind={k} kinds={kinds} active={k === tool} />
            ))}
          </div>
          <span className="flyout-hint muted">Press {activeSlot + 1} again to switch</span>
        </div>
      )}
      <div className="tool-hint" aria-live="polite">
        {tool === null ? (
          <span>Pick a building with 1–8. Click a building to inspect it.</span>
        ) : (
          <>
            <span>
              <strong>{KIND_NAME[tool]}</strong> facing {DIR_NAME[dir]}
              {isPath(tool) ? ' · drag to lay a line' : ''}
              {toolInfo && toolInfo.needs_item !== NONE ? ` · uses one ${session.item(toolInfo.needs_item)?.name ?? 'item'}` : ''}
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
      <div className="toolbar panel" role="toolbar" aria-label="Buildings">
        {SLOTS.map((slot, i) => {
          const remembered = tool !== null && slot.includes(tool) ? tool : memory[i]!;
          const shown = info(kinds, remembered)?.unlocked ? remembered : (slot.find((k) => info(kinds, k)?.unlocked) ?? slot[0]!);
          const k = info(kinds, shown);
          const locked = !k?.unlocked;
          const active = i === activeSlot;
          const crated = slot.reduce((n, kind) => n + (info(kinds, kind)?.crated ?? 0), 0);
          return (
            <button
              key={i}
              type="button"
              className={`tool${active ? ' active' : ''}${locked ? ' locked' : ''}${tutorialSlot === i ? ' guide' : ''}`}
              aria-pressed={active}
              aria-label={`${i + 1}: ${KIND_NAME[shown]}${locked ? `, locked: unlocks with ${unlockLabel(shown)}` : ''}${slot.length > 1 ? `, ${slot.length} variants` : ''}`}
              title={locked ? `Unlocks with ${unlockLabel(shown)}` : KIND_NAME[shown]}
              onClick={() => session.pressSlot(i)}
            >
              <span className="hotkey num">{i + 1}</span>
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
                  Charter {UNLOCKED_BY[shown]}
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
