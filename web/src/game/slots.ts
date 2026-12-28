import { Kind, type Dir } from '../core/ids';

/** The eight toolbar slots. Pressing a slot's key again cycles through its unlocked variants. */
export const SLOTS: readonly (readonly Kind[])[] = [
  [Kind.belt, Kind.splitter, Kind.tunnel, Kind.sorter, Kind.express],
  [Kind.extractor],
  [Kind.furnace],
  [Kind.press, Kind.lathe],
  [Kind.loom],
  [Kind.assembler, Kind.vat],
  [Kind.depot, Kind.rail],
  [Kind.drive, Kind.hall],
];

export const KIND_NAME: Record<Kind, string> = {
  [Kind.belt]: 'Belt',
  [Kind.splitter]: 'Splitter',
  [Kind.tunnel]: 'Tunnel',
  [Kind.sorter]: 'Sorter',
  [Kind.express]: 'Express Belt',
  [Kind.extractor]: 'Extractor',
  [Kind.furnace]: 'Furnace',
  [Kind.press]: 'Press',
  [Kind.lathe]: 'Lathe',
  [Kind.loom]: 'Loom',
  [Kind.assembler]: 'Assembler',
  [Kind.vat]: 'Vat',
  [Kind.depot]: 'Depot',
  [Kind.drive]: 'Steam Drive',
  [Kind.rail]: 'Rail Depot',
  [Kind.hall]: 'Exhibition Hall',
};

export const KIND_ABOUT: Record<Kind, string> = {
  [Kind.belt]: 'Carries items one tile at a time toward its arrow.',
  [Kind.splitter]: 'Shares one line between its outputs, turn and turn about.',
  [Kind.tunnel]: 'Carries items under whatever stands between an entrance and its exit.',
  [Kind.sorter]: 'Sends the chosen item straight on and everything else to the sides.',
  [Kind.express]: 'A belt that runs twice as fast.',
  [Kind.extractor]: 'Digs the deposit beneath it and pushes the raw material out of its front.',
  [Kind.furnace]: 'Smelts or bakes one input.',
  [Kind.press]: 'Presses one input flat: plates, sheets, panes.',
  [Kind.lathe]: 'Turns one input into rods, screws and shafts.',
  [Kind.loom]: 'Weaves one input into thread and cloth.',
  [Kind.assembler]: 'Joins two different inputs into one new thing.',
  [Kind.vat]: 'Steeps two inputs together in a chemical bath.',
  [Kind.depot]: 'Sends what it receives to the warehouse, where the market buys it.',
  [Kind.drive]: 'Burns coal to run every machine within 3 tiles at double speed.',
  [Kind.rail]: 'A depot that ships by rail: deliveries count for more.',
  [Kind.hall]: 'Shows five of your patented inventions to the jury of the Great Exhibition.',
};

/** Charter whose completion unlocks a kind. Kinds absent here are open from the start. */
export const UNLOCKED_BY: Partial<Record<Kind, number>> = {
  [Kind.press]: 1,
  [Kind.lathe]: 1,
  [Kind.splitter]: 2,
  [Kind.loom]: 2,
  [Kind.assembler]: 3,
  [Kind.tunnel]: 3,
  [Kind.sorter]: 4,
  [Kind.vat]: 4,
  [Kind.express]: 4,
  [Kind.drive]: 5,
  [Kind.rail]: 6,
  [Kind.hall]: 7,
};

export const CHARTER_TITLES = [
  'Open for Business',
  'The Toolmaker',
  'Cottage Industry',
  'The Works',
  'Age of Steam',
  'Dark Satanic Mills',
  'The Iron Road',
  'The Great Exhibition',
] as const;

export function unlockLabel(kind: Kind): string {
  const n = UNLOCKED_BY[kind];
  return n ? `Charter ${n}: ${CHARTER_TITLES[n - 1] ?? ''}` : '';
}

/** Kinds that lay a path when dragged. */
export function isPath(kind: Kind | null): boolean {
  return kind === Kind.belt || kind === Kind.express;
}

export function sizeOf(kind: Kind): number {
  return kind === Kind.hall ? 3 : 1;
}

export function slotOf(kind: Kind): number {
  return SLOTS.findIndex((kinds) => kinds.includes(kind));
}

/** Where a kind sits on the toolbar, in words that suit keys and touch alike: "slot 5", or for a later variant "slot 1, in the row above the toolbar". */
export function whereIs(kind: Kind): string {
  const slot = slotOf(kind);
  return SLOTS[slot]![0] === kind ? `slot ${slot + 1}` : `slot ${slot + 1}, in the row above the toolbar`;
}

export interface SlotPress {
  tool: Kind | null;
  /** Set when every kind in the slot is still locked: the first of them, for the message. */
  locked: Kind | null;
}

/**
 * A slot key or click. A new slot selects its remembered variant (or the first unlocked one);
 * the active slot cycles to its next unlocked variant, and a slot with one usable variant toggles off.
 */
export function pressSlot(
  slot: number,
  tool: Kind | null,
  memory: readonly Kind[],
  unlocked: (k: Kind) => boolean,
): SlotPress {
  const kinds = SLOTS[slot];
  if (!kinds) return { tool, locked: null };
  const open = kinds.filter(unlocked);
  if (open.length === 0) return { tool, locked: kinds[0] ?? null };
  if (tool !== null && kinds.includes(tool)) {
    if (open.length === 1 && open[0] === tool) return { tool: null, locked: null };
    const start = kinds.indexOf(tool);
    for (let i = 1; i <= kinds.length; i++) {
      const k = kinds[(start + i) % kinds.length]!;
      if (unlocked(k)) return { tool: k, locked: null };
    }
  }
  const remembered = memory[slot];
  return { tool: remembered !== undefined && unlocked(remembered) ? remembered : open[0]!, locked: null };
}

export const DIR_NAME = ['north', 'east', 'south', 'west'] as const;

export function rotate(dir: Dir, back: boolean): Dir {
  return ((dir + (back ? 3 : 1)) % 4) as Dir;
}
