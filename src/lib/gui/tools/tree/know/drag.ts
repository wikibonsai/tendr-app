/**
 * the `Knowtree` drag-and-drop logic.
 *
 * Calculates drop positions and grafts nodes when they are dragged
 * within the tree
 */

import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';

import type { kernel } from '@wikibonsai/synth-core';

import type { DragDropIndicator } from '$lib/gui/state';
import { armPress } from '$lib/gui/interact/dnd/pointer-drag';
import { NOT_MOVED_HINT } from '$lib/gui/interact/name-conflict';
import type { TreeNode } from './read';
import type { KnowtreeState } from './state';

export type DropPosition = 'before' | 'inside' | 'after';

/** where graft puts a node for each drop position */
const DROP_AT: Record<DropPosition, kernel.At> = {
  before: 'before_sibling',
  inside: 'last_child',
  after: 'after_sibling',
};

export interface DragState {
  draggedNode: string | null;
  dropTarget: string | null;
  dropPosition: DropPosition | null;
}

export const INITIAL_DRAG_STATE: DragState = {
  draggedNode: null,
  dropTarget: null,
  dropPosition: null,
};

/**
 * calculate drop position based on cursor Y position within the target element.
 * Top 25% = before, middle 50% = inside, bottom 25% = after
 */
export function calcDropPosition(clientY: number, rect: DOMRect): DropPosition {
  const y = clientY - rect.top;
  const h = rect.height;
  if (y < h * 0.25) return 'before';
  if (y > h * 0.75) return 'after';
  return 'inside';
}

/**
 * prepare drag data from current selection.
 * Returns the updated selection and the items being dragged
 */
export function prepareDrag(
  name: string,
  selected: Set<string>,
): { selected: Set<string>; draggedNode: string } {
  if (selected.size > 0 && !selected.has(name)) {
    return { selected: new Set([name]), draggedNode: name };
  } else if (selected.size === 0) {
    return { selected: new Set([name]), draggedNode: name };
  }
  return { selected, draggedNode: name };
}

/** the tree can't hold this move: the root stays, and a node can't land in its own subtree */
export function refusesMove(tree: kernel.CmdReturns<'tree'>, item: string, target: string | null): boolean {
  if (item === tree.root || item === target) return true;
  const node: TreeNode | undefined = tree.nodes?.find((n: TreeNode): boolean => n.name === target);
  return node?.ancestors.includes(item) ?? false;
}

/**
 * perform the drop: graft each node against the target. Inside is the last child, and
 * a branch's children live in its own file; the command picks the files
 */
export async function performDrop(
  cmd: Pick<kernel.Cmds, 'graft'>,
  movedItems: string[],
  targetName: string,
  position: DropPosition,
): Promise<void> {
  for (const item of movedItems) {
    await cmd.graft(item, targetName, { at: DROP_AT[position] });
  }
}

// drag-zone WIRING — the sibling of file/drag.ts's createFileDrag. Resolves the row
// under the pointer via `.tree-cell`'s data-node-name, computes before/inside/after,
// and routes a drop through performDrop. Extracted from Knowtree.svelte so the component
// just registers the zone + binds the handle press.

/** resolve the tree row (name + rect) under a viewport point via `.tree-cell` */
export function rowAt(x: number, y: number): { name: string; rect: DOMRect } | null {
  const cell: Element | null | undefined = document.elementFromPoint(x, y)?.closest?.('.tree-cell');
  const name: string | null | undefined = cell?.getAttribute('data-node-name');
  if (!cell || !name) return null;
  return { name, rect: cell.getBoundingClientRect() };
}

/** the rect of the toolbar's root cell under a viewport point: the root is drawn there, not as a row */
export function rootCellAt(x: number, y: number): DOMRect | null {
  const cell: Element | null | undefined = document.elementFromPoint(x, y)?.closest?.('.root-cell');
  return cell ? cell.getBoundingClientRect() : null;
}

export interface KnowtreeDragDeps {
  /** the drag-zone id (also the payload's nodeId) */
  zoneId: string;
  treeState: KnowtreeState;
  getTree: () => kernel.CmdReturns<'tree'> | null;
  /** the vault command performDrop grafts with */
  cmd: Pick<kernel.Cmds, 'graft'>;
  /** tell the user a move failed, and why (the toast store) */
  fail: (title: string, error: unknown) => void;
  /** the app's drag payload and drop indicator a node press arms with */
  indicator: Writable<DragDropIndicator>;
}

export interface KnowtreeDrag {
  /** ⠿-handle press → arm a drag whose payload is the current selection (or this row) */
  armNodePress(event: PointerEvent, name: string): void;
  /** pointer moved over the zone → set/clear the before/inside/after drop indicator */
  over(x: number, y: number): void;
  /** pointer released over the zone → reparent/reorder via performDrop */
  drop(x: number, y: number): Promise<void>;
  /** pointer left the zone → clear the indicator */
  leave(): void;
}

export function createKnowtreeDrag({ zoneId, treeState, getTree, cmd, fail, indicator }: KnowtreeDragDeps): KnowtreeDrag {
  const { draggedNode, dropPosition, selected } = treeState;

  /** the drop target under the pointer: a tree row, or the root cell, which takes drops inside it only */
  function targetAt(x: number, y: number): { name: string; rect: DOMRect; pos: DropPosition } | null {
    const row: { name: string; rect: DOMRect } | null = rowAt(x, y);
    if (row) return { ...row, pos: calcDropPosition(y, row.rect) };
    const rect: DOMRect | null = rootCellAt(x, y);
    const tree: kernel.CmdReturns<'tree'> | null = getTree();
    return rect && tree ? { name: tree.root, rect, pos: 'inside' } : null;
  }

  return {
    armNodePress(event: PointerEvent, name: string): void {
      armPress(event, {
        kind: 'knowtree-node',
        label: name,
        indicator,
        getPayload: (): { itemId: string; nodeId: string }[] =>
          // (evaluated at the drag threshold, not on press)
          treeState.beginDrag(name).map((n: string) => ({ itemId: n, nodeId: zoneId })),
        onEnd: treeState.resetDrag,
      });
    },

    over(x: number, y: number): void {
      const row = targetAt(x, y);
      const dragged = get(draggedNode);
      if (!row || !dragged || row.name === dragged || get(selected).has(row.name)) {
        treeState.clearDrop();
        return;
      }
      treeState.setDrop(row.name, row.pos);
    },

    async drop(x: number, y: number): Promise<void> {
      const row = targetAt(x, y);
      const dragged = get(draggedNode);
      const pos = get(dropPosition);
      const tree = getTree();
      if (!row || !dragged || !pos || get(selected).has(row.name) || !tree) {
        treeState.resetDrag();
        return;
      }
      const sel = get(selected);
      const movedItems = sel.size > 0 ? Array.from(sel) : [dragged];
      if (movedItems.some((item: string): boolean => refusesMove(tree, item, row.name))) {
        treeState.flashRefusedHint(NOT_MOVED_HINT, row.rect);
        treeState.resetDrag();
        return;
      }
      // one item at a time, so a failure names its item. The tree is read back from the
      // vault, so the items before it show as moved and there is no model to roll back.
      for (const item of movedItems) {
        try {
          await performDrop(cmd, [item], row.name, pos);
        } catch (e) {
          fail(`Could not move "${item}"`, e);
          break;
        }
      }
      treeState.clearSelection();
      treeState.resetDrag();
    },

    leave(): void {
      treeState.clearDrop();
    },
  };
}
