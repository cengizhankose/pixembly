import { Ev, Kind, type Kind as KindT } from '../core/ids';
import type { GameEvent } from '../core/core';

export type TutorialHint = 'patent' | 'charter';

export interface TutorialStep {
  id: string;
  charter: 1 | 2;
  title: string;
  /** For keyboard and mouse. */
  text: string;
  /** For touch screens (pointer: coarse): no keys, no hover. */
  touch: string;
  /** Toolbar slot to highlight (0-based). */
  slot: number | null;
  hint: TutorialHint | null;
  /** Done once the running total of this event (of this kind, for builds) reaches `count`. */
  event: number;
  kind?: KindT;
  /** A build only counts when it stands on this deposit (its item name). */
  deposit?: string;
  count: number;
  /** Index of the charter goal the step serves: once that goal is met the step is passed over. */
  goal?: number;
}

export const TUTORIAL: readonly TutorialStep[] = [
  {
    id: 'extractor',
    charter: 1,
    title: 'Dig some ore',
    text: 'Press 2 for an Extractor and set it on Iron Ore. The strip above the toolbar names the deposit under the cursor.',
    touch: 'Tap the Extractor (slot 2), then tap an Iron Ore deposit. The strip above the toolbar names the deposit you touch.',
    slot: 1,
    hint: null,
    event: Ev.built,
    kind: Kind.extractor,
    deposit: 'Iron Ore',
    count: 1,
  },
  {
    id: 'belt',
    charter: 1,
    title: 'Lay a belt',
    text: "Press 1 and drag a belt away from the extractor's arrow. It turns corners by itself.",
    touch: "Tap the Belt (slot 1) and drag away from the extractor's arrow. It turns corners by itself.",
    slot: 0,
    hint: null,
    event: Ev.built,
    kind: Kind.belt,
    count: 3,
  },
  {
    id: 'furnace',
    charter: 1,
    title: 'Light a furnace',
    text: "Press 3 and place a Furnace at the end of the belt. It smelts ore into ingots. A machine's arrow is its output; R turns it.",
    touch: "Tap the Furnace (slot 3) and place it at the end of the belt. It smelts ore into ingots. A machine's arrow is its output; Rotate turns it.",
    slot: 2,
    hint: null,
    event: Ev.built,
    kind: Kind.furnace,
    count: 1,
  },
  {
    id: 'depot',
    charter: 1,
    title: 'Ship to a depot',
    text: 'Belt the furnace output to a Depot (key 7). The depot sends goods to market.',
    touch: 'Belt the furnace output to a Depot (slot 7). The depot sends goods to market.',
    slot: 6,
    hint: null,
    event: Ev.built,
    kind: Kind.depot,
    count: 1,
  },
  {
    id: 'ingot',
    charter: 1,
    title: 'First ingot',
    text: 'Watch the furnace. The first ingot out of it will be your first invention.',
    touch: 'Watch the furnace. The first ingot out of it will be your first invention.',
    slot: null,
    hint: null,
    event: Ev.invention,
    count: 1,
  },
  {
    id: 'patent',
    charter: 1,
    title: 'File the patent',
    text: 'Claim it before a rival does: File patent on the card, or press P for the Patent Office.',
    touch: 'Claim it before a rival does: File patent on the card, or open the Patent Office from the top bar.',
    slot: null,
    hint: 'patent',
    event: Ev.patented,
    count: 1,
  },
  {
    id: 'charter1',
    charter: 1,
    title: 'Fulfil the charter',
    text: 'Deliver 10 Iron Ingots to the depot. The charter card on the left keeps the count.',
    touch: 'Deliver 10 Iron Ingots to the depot. The charter card keeps the count.',
    slot: null,
    hint: 'charter',
    event: Ev.charter,
    count: 1,
  },
  {
    id: 'press',
    charter: 2,
    title: 'A press for plates',
    text: 'Press and Lathe are yours. Choose the Press (key 4) and belt iron ingots into it: it makes Iron Plate.',
    touch: 'Press and Lathe are yours. Tap the Press (slot 4) and belt iron ingots into it: it makes Iron Plate.',
    slot: 3,
    hint: null,
    event: Ev.built,
    kind: Kind.press,
    count: 1,
    goal: 0,
  },
  {
    id: 'lathe',
    charter: 2,
    title: 'A lathe for rods',
    text: 'Press 4 twice, or click the Lathe in the row above the toolbar. It turns ingots into rods.',
    touch: 'Tap slot 4, then the Lathe in the row above the toolbar. It turns ingots into rods.',
    slot: 3,
    hint: null,
    event: Ev.built,
    kind: Kind.lathe,
    count: 1,
    goal: 1,
  },
  {
    id: 'patent2',
    charter: 2,
    title: 'Secure a patent',
    text: 'The charter wants a patent to your name. The Patent Office (P) lists everything you can claim.',
    touch: 'The charter wants a patent to your name. The Patent Office in the top bar lists everything you can claim.',
    slot: null,
    hint: 'patent',
    event: Ev.patented,
    count: 1,
    goal: 2,
  },
  {
    id: 'charter2',
    charter: 2,
    title: 'The Toolmaker',
    text: 'Deliver 10 plates and 10 rods. From here on, the charter card shows how each goal is made.',
    touch: 'Deliver 10 plates and 10 rods. From here on, the charter card shows how each goal is made.',
    slot: null,
    hint: 'charter',
    event: Ev.charter,
    count: 2,
  },
];

/** The step's text for this screen: touch screens get the version without keys and hover. */
export function tutorialText(step: TutorialStep): string {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return coarse ? step.touch : step.text;
}

export interface TutorialState {
  step: number;
  /** Running totals: `type` for most events, `type:kind` for builds, `type:kind@deposit` for builds on a deposit. */
  counts: Record<string, number>;
}

const keyOf = (event: number, kind?: number, deposit?: string) =>
  (kind === undefined ? String(event) : `${event}:${kind}`) + (deposit === undefined ? '' : `@${deposit}`);

/**
 * Event-driven tutorial. Steps can be done out of order: totals are kept from the start, and a step
 * whose charter goal is already met (fed in by `goals`) is passed over.
 */
export class Tutorial {
  step = 0;
  private counts: Record<string, number> = {};
  /** Which goals of `charter` are met; not saved, the session feeds it from the core. */
  private met: { charter: number; goals: boolean[] } = { charter: 0, goals: [] };

  constructor(state?: TutorialState) {
    if (state) {
      this.step = state.step;
      this.counts = { ...state.counts };
    }
  }

  get current(): TutorialStep | null {
    return TUTORIAL[this.step] ?? null;
  }

  get done(): boolean {
    return this.step >= TUTORIAL.length;
  }

  state(): TutorialState {
    return { step: this.step, counts: { ...this.counts } };
  }

  /** The deposit the current step wants a build of `kind` on, if it wants one. */
  wantsDeposit(kind: number): string | null {
    const s = this.current;
    return s && s.event === Ev.built && s.kind === kind && s.deposit !== undefined ? s.deposit : null;
  }

  /** `deposit`: name of the deposit under a build, when the session looked it up. Returns true when the step changed. */
  feed(ev: GameEvent, deposit?: string): boolean {
    const [type, a] = ev;
    if (type === Ev.built) {
      this.bump(keyOf(type, a));
      if (deposit !== undefined) this.bump(keyOf(type, a, deposit));
    } else if (type === Ev.charter) this.counts[keyOf(type)] = Math.max(this.counts[keyOf(type)] ?? 0, a);
    else if (type === Ev.invention || type === Ev.patented) this.bump(keyOf(type));
    else return false;
    return this.advance();
  }

  /** The active charter's goals, met or not, in charter order. Returns true when the current step changed. */
  goals(charter: number, met: boolean[]): boolean {
    this.met = { charter, goals: met };
    return this.advance();
  }

  skip(): void {
    this.step = TUTORIAL.length;
  }

  /** A save loaded past the tutorial's charters jumps ahead. `charter` is the active one (1..9). */
  syncCharter(charter: number): boolean {
    const first = TUTORIAL.findIndex((s) => s.charter >= charter);
    const target = first < 0 ? TUTORIAL.length : first;
    if (target <= this.step) return false;
    this.step = target;
    this.counts[keyOf(Ev.charter)] = Math.max(this.counts[keyOf(Ev.charter)] ?? 0, charter - 1);
    return true;
  }

  private bump(key: string): void {
    this.counts[key] = (this.counts[key] ?? 0) + 1;
  }

  private advance(): boolean {
    const before = this.step;
    for (let s = this.current; s; s = this.current) {
      const goalMet = s.goal !== undefined && this.met.charter === s.charter && this.met.goals[s.goal] === true;
      if (!goalMet && (this.counts[keyOf(s.event, s.kind, s.deposit)] ?? 0) < s.count) break;
      this.step++;
    }
    return this.step !== before;
  }
}
