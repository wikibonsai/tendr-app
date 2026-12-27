/**
 * pure helpers for ActivityBar.svelte: which actions sit on the left and right rails,
 * kept DOM-free so they're unit-testable. (The drop-slot geometry lives in the shared
 * slotFromPointer / slotIndicatorPos in interact/dnd/pointer-drag.ts.)
 */

export type RailSide = 'left' | 'right';

export interface ActivityRails {
  left: string[];
  right: string[];
}

export const DEFAULT_RAILS: ActivityRails = {
  left: ['zen', 'graph'],
  right: ['wizard', 'jot', 'daily'],
};

/**
 * the rail layout: each saved rail filtered to still-known actions (an id saved on
 * both rails stays left), then any known action not yet placed joins its default
 * rail (left when it has none) so new actions show up
 */
export function orderActivityRails(saved: Partial<ActivityRails> | undefined, knownIds: string[], defaults: ActivityRails): ActivityRails {
  const left: string[] = (saved?.left ?? defaults.left).filter((id: string) => knownIds.includes(id));
  const right: string[] = (saved?.right ?? defaults.right).filter((id: string) => knownIds.includes(id) && !left.includes(id));
  for (const id of knownIds) {
    if (left.includes(id) || right.includes(id)) continue;
    if (defaults.right.includes(id)) right.push(id);
    else left.push(id);
  }
  return { left, right };
}

/**
 * drop the dragged actions onto `side` at `slot` (measured against that rail as
 * drawn, dragged items included), taking them off whichever rail held them
 */
export function moveToRail(rails: ActivityRails, draggedIds: string[], side: RailSide, slot: number): ActivityRails {
  const all: string[] = [...rails.left, ...rails.right];
  const dragged: string[] = draggedIds.filter((id: string) => all.includes(id));
  if (dragged.length === 0) return { left: [...rails.left], right: [...rails.right] };
  const target: string[] = rails[side];
  // every dragged item that sat before the slot shifts the insertion point left once removed
  const adjusted: number = slot - target.slice(0, slot).filter((id: string) => dragged.includes(id)).length;
  const kept: string[] = target.filter((id: string) => !dragged.includes(id));
  kept.splice(adjusted, 0, ...dragged);
  const other: RailSide = side === 'left' ? 'right' : 'left';
  const result: ActivityRails = { left: [], right: [] };
  result[side] = kept;
  result[other] = rails[other].filter((id: string) => !dragged.includes(id));
  return result;
}
