import { NONE, Op, type Dir, type Kind } from '../core/ids';

/** A core command: `>= 0` on success. `quiet` keeps a failure off the screen. */
export type Command = (op: Op, a: number, b: number, c: number, d: number, quiet?: boolean) => number;

export type UndoAction =
  | { t: 'place'; kind: Kind; x: number; y: number; dir: Dir; filter?: number }
  | { t: 'remove'; kind: Kind; x: number; y: number; dir: Dir; filter: number }
  | { t: 'rotate'; x: number; y: number; from: Dir; to: Dir };

/** What undoes `a`. A removed building comes back with its sorter filter. */
export function inverse(a: UndoAction): UndoAction {
  switch (a.t) {
    case 'place':
      return { t: 'remove', kind: a.kind, x: a.x, y: a.y, dir: a.dir, filter: -1 };
    case 'remove':
      return { t: 'place', kind: a.kind, x: a.x, y: a.y, dir: a.dir, filter: a.filter };
    case 'rotate':
      return { t: 'rotate', x: a.x, y: a.y, from: a.to, to: a.from };
  }
}

/** Carries out `actions` as popped from an `UndoStack`. */
export function applyUndo(actions: readonly UndoAction[], command: Command): void {
  for (const a of actions) {
    if (a.t === 'place') {
      if (command(Op.place, a.kind, a.x, a.y, a.dir) >= 0 && a.filter !== undefined && a.filter >= 0 && a.filter !== NONE) {
        command(Op.configure, a.x, a.y, a.filter, 0, true);
      }
    } else if (a.t === 'remove') {
      command(Op.remove, a.x, a.y, 0, 0);
    } else {
      command(Op.rotate, a.x, a.y, a.to, 0);
    }
  }
}

/** Groups of build actions; one drag is one group. Oldest groups fall off past `limit`. */
export class UndoStack {
  private groups: UndoAction[][] = [];

  constructor(private readonly limit = 100) {}

  push(group: readonly UndoAction[]): void {
    if (group.length === 0) return;
    this.groups.push(group.slice());
    if (this.groups.length > this.limit) this.groups.shift();
  }

  /** The newest group, in the order its actions should be undone. */
  pop(): UndoAction[] | null {
    const g = this.groups.pop();
    return g ? g.reverse().map(inverse) : null;
  }

  clear(): void {
    this.groups = [];
  }

  get size(): number {
    return this.groups.length;
  }
}
