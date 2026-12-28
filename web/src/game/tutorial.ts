import { Ev, Kind, type Kind as KindT } from '../core/ids';
import type { GameEvent } from '../core/core';

export type TutorialHint = 'patent' | 'charter';

export interface TutorialStep {
  id: string;
  charter: 1 | 2;
  title: string;
  text: string;
  /** Toolbar slot to highlight (0-based). */
  slot: number | null;
  hint: TutorialHint | null;
  /** Done once the running total of this event (of this kind, for builds) reaches `count`. */
  event: number;
  kind?: KindT;
  count: number;
  /** Index of the charter goal the step serves: once that goal is met the step is passed over. */
  goal?: number;
}

export const TUTORIAL: readonly TutorialStep[] = [
  {
    id: 'extractor',
    charter: 1,
    title: 'Dig some ore',
    text: 'Press 2 for an Extractor and set it on an iron ore deposit. Hover a tile to read what lies beneath.',
    slot: 1,
    hint: null,
    event: Ev.built,
    kind: Kind.extractor,
    count: 1,
  },
  {
    id: 'belt',
    charter: 1,
    title: 'Lay a belt',
    text: "Press 1 and drag a belt away from the extractor's arrow. It turns corners by itself.",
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
    text: 'Press 3 and place a Furnace at the end of the belt. It smelts ore into ingots.',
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
    slot: null,
    hint: 'charter',
    event: Ev.charter,
    count: 1,
  },
  {
    id: 'press',
    charter: 2,
    title: 'A press for plates',
    text: 'Press and Lathe are yours. Press 4 and feed iron ingots to a Press for Iron Plate.',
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
    text: 'Press 4 again to switch to the Lathe. It turns ingots into rods.',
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
    text: 'Deliver 10 plates and 10 rods. After that the works are yours to run.',
    slot: null,
    hint: 'charter',
    event: Ev.charter,
    count: 2,
  },
];

export interface TutorialState {
  step: number;
  /** Running totals: `type` for most events, `type:kind` for builds. */
  counts: Record<string, number>;
}

const keyOf = (event: number, kind?: number) => (kind === undefined ? String(event) : `${event}:${kind}`);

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

  /** Returns true when the current step changed. */
  feed(ev: GameEvent): boolean {
    const [type, a] = ev;
    if (type === Ev.built) this.bump(keyOf(type, a));
    else if (type === Ev.charter) this.counts[keyOf(type)] = Math.max(this.counts[keyOf(type)] ?? 0, a);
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
      if (!goalMet && (this.counts[keyOf(s.event, s.kind)] ?? 0) < s.count) break;
      this.step++;
    }
    return this.step !== before;
  }
}
