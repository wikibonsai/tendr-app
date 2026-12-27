/**
 * draggable context-pane reorder — the pointer-drag wiring shared by every
 * context view whose accordion sections reorder (ContextPhase's phase panes
 * + ContextRefs' linked/unlinked panes). One drag zone over the pane column;
 * over/drop resolve the pane under the pointer via its `data-pane-id`, and the
 * owner's pane-order array is rewritten through `setOrder`.
 *
 * Mirrors the html5-free pointer machine (gui/interact/dnd/pointer-drag): a
 * 'context-pane' payload kind, armed on pointerdown over a pane's drag handle
 */
import type { Writable } from 'svelte/store';

import { getDragDropIndicator } from '$lib/gui/context';
import type { DragDropIndicator } from '$lib/gui/state';
import { registerDragZone, armPress } from '$lib/gui/interact/dnd/pointer-drag';

export interface PaneReorder {
  /** the pane currently hovered as a drop target (null = none) */
  readonly dropTargetPane: string | null;
  /** whether a drop would land before/after that target */
  readonly dropPosition: 'before' | 'after' | null;
  /** arm a pane drag on pointerdown (the pane's drag handle / wrapper) */
  arm: (e: PointerEvent, paneId: string) => void;
}

/**
 * register a pane drag zone under `zoneId()` (unique, and also the ContextView `dragZone`
 * value) and answer its drop-target state plus `arm`. A drop moves the dragged pane before
 * or after the pane under the pointer in the order `getOrder` reads, then hands the new
 * order to `setOrder`
 */
export function usePaneReorder(
  zoneId: () => string,
  getOrder: () => string[],
  setOrder: (order: string[]) => void,
): PaneReorder {
  let draggedPane: string | null = $state(null);
  let dropTargetPane: string | null = $state(null);
  let dropPosition: 'before' | 'after' | null = $state(null);
  const indicator: Writable<DragDropIndicator> = getDragDropIndicator();

  function paneAt(x: number, y: number): { paneId: string; rect: DOMRect } | null {
    const el: Element | null | undefined = document.elementFromPoint(x, y)?.closest?.('[data-pane-id]');
    const paneId: string | null | undefined = el?.getAttribute('data-pane-id');
    if (!el || !paneId) return null;
    return { paneId, rect: el.getBoundingClientRect() };
  }

  function overAt(x: number, y: number): void {
    const hit = paneAt(x, y);
    if (!hit || !draggedPane || hit.paneId === draggedPane) { dropTargetPane = null; dropPosition = null; return; }
    dropPosition = y < hit.rect.top + hit.rect.height / 2 ? 'before' : 'after';
    dropTargetPane = hit.paneId;
  }

  function dropAt(x: number, y: number): void {
    const hit = paneAt(x, y);
    if (!hit || !draggedPane || hit.paneId === draggedPane) { reset(); return; }
    const order: string[] = getOrder();
    const fromIdx: number = order.indexOf(draggedPane);
    let toIdx: number = order.indexOf(hit.paneId);
    if (fromIdx === -1 || toIdx === -1) { reset(); return; }
    const next: string[] = [...order];
    next.splice(fromIdx, 1);
    if (fromIdx < toIdx) toIdx--;
    if (dropPosition === 'after') toIdx++;
    next.splice(toIdx, 0, draggedPane);
    setOrder(next);
    reset();
  }

  function reset(): void { draggedPane = null; dropTargetPane = null; dropPosition = null; }

  $effect(() => registerDragZone(zoneId(), {
    kinds: ['context-pane'],
    over: overAt,
    drop: dropAt,
    leave: (): void => { dropTargetPane = null; dropPosition = null; },
  }));

  function arm(e: PointerEvent, paneId: string): void {
    armPress(e, {
      kind: 'context-pane',
      label: paneId,
      indicator,
      getPayload: (): { itemId: string; nodeId: string }[] => {
        draggedPane = paneId;
        return [{ itemId: paneId, nodeId: zoneId() }];
      },
      onEnd: reset,
    });
  }

  return {
    get dropTargetPane(): string | null { return dropTargetPane; },
    get dropPosition(): 'before' | 'after' | null { return dropPosition; },
    arm,
  };
}
