import type { ItemInfo } from '../core/core';
import { NONE } from '../core/ids';

type Made = Pick<ItemInfo, 'a' | 'b' | 'raw' | 'made'>;

export function inputsOf(item: Made): number[] {
  return [item.a, item.b].filter((x) => x >= 0 && x !== NONE);
}

/**
 * Everything still to be made for `goal`, in the order to make it, ending with the goal itself.
 * Inputs the player has already made or can dig are left out.
 */
export function stepsTo(goal: number, item: (i: number) => Made | null): number[] {
  const steps: number[] = [];
  const seen = new Set<number>();
  const visit = (i: number) => {
    const info = item(i);
    if (!info || info.raw || seen.has(i) || (info.made && i !== goal)) return;
    seen.add(i);
    inputsOf(info).forEach(visit);
    steps.push(i);
  };
  visit(goal);
  return steps;
}
