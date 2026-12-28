import type { Dir, Kind } from '../core/ids';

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
