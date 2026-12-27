/**
 * the `FileTree` drag-and-drop wiring — the file-tree's side of the shared pointer-drag
 * machine (see gui/interact/dnd/pointer-drag.ts for why HTML5 dnd is out).
 *
 * One zone covers the tree; over/drop resolve the row under the pointer via its
 * `data-fe-path` / `data-fe-type` attributes, then route a valid folder drop to
 * `performMove` (a command). The self/descendant guard is the one pure predicate
 * (`isValidDropTarget`), used by both the drag-over highlight and the drop. A drop into
 * the dragged folder's own subfolder is refused out loud (`refuse`, a toast); a release on
 * the dragged row itself is the drag ending where it began, so it says nothing.
 *
 * Extracted from FileTree.svelte so the component just registers the zone + binds the
 * handle press. Reactive UI state (selection, cursor mode-flags, drag-over highlight)
 * is the injected per-pane `treeState`; the in-flight dragged paths are private here
 */

import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import type { FileTreeState } from './state';
import type { DragDropIndicator } from '$lib/gui/state';
import { armPress } from '$lib/gui/interact/dnd/pointer-drag';

/** a drag may not drop onto itself or into its own descendants */
export function isValidDropTarget(draggedPath: string, targetPath: string): boolean {
  return draggedPath !== targetPath && !targetPath.startsWith(draggedPath + '/');
}

/** resolve the tree row under a viewport point via its `data-fe-path` / `data-fe-type`, and where it sits */
export function rowAt(x: number, y: number): { path: string; type: string; rect: DOMRect } | null {
  const row: Element | null | undefined = document.elementFromPoint(x, y)?.closest?.('[data-fe-path]');
  const path: string | null | undefined = row?.getAttribute('data-fe-path');
  if (!row || !path) return null;
  return { path, type: row.getAttribute('data-fe-type') ?? 'file', rect: row.getBoundingClientRect() };
}

export interface FileDragDeps {
  /** the drag-zone id (also the payload's nodeId) */
  zoneId: string;
  treeState: FileTreeState;
  /** apply a resolved move (a command); `rect` is the dropped row, or the pointer on empty space, where a refused drop says why */
  performMove: (sourcePath: string, targetPath: string, rect: DOMRect) => void;
  /** tell the user a drop was refused, and why (the toast store's notify) */
  refuse: (title: string, detail: string) => void;
  /** the vault root path — a drop on empty space (below the rows) lands here */
  getRootPath: () => string;
  /** the app's drag payload and drop indicator a handle press arms with */
  indicator: Writable<DragDropIndicator>;
}

export interface FileDrag {
  /** ⠿-handle press → arm a drag whose payload is the current selection (or this row) */
  armHandlePress(event: PointerEvent, path: string): void;
  /** pointer moved over the zone → set/clear the drag-over folder highlight */
  over(x: number, y: number): void;
  /** pointer released over the zone → move each dragged path into the target folder */
  drop(x: number, y: number): void;
  /** pointer left the zone → clear the highlight */
  leave(): void;
}

export function createFileDrag({ zoneId, treeState, performMove, refuse, getRootPath, indicator }: FileDragDeps): FileDrag {
  const { selected, focusNode, dragOverPath } = treeState;
  // in-flight dragged paths — private (the markup reads dragOverPath/isMovingNode, not this)
  let draggedPaths: string[] | null = null;

  function validTarget(path: string): boolean {
    if (!draggedPaths) return false;
    return draggedPaths.every((p: string) => isValidDropTarget(p, path));
  }

  // resolve the drop target under the pointer: a folder row drops INTO it; empty space
  // (below the rows, no row resolved) drops into the vault ROOT; a file row is a no-op
  // (null) so the highlight and the drop always agree on where an item lands.
  function targetFor(row: { path: string; type: string } | null): string | null {
    if (row) return row.type === 'folder' ? row.path : null;
    return getRootPath();
  }

  return {
    armHandlePress(event: PointerEvent, path: string): void {
      const f = get(focusNode);
      if (f.isCreatingNewNode || f.isRenamingNode) return;
      armPress(event, {
        kind: 'file-node',
        label: twine.basename(path),
        indicator,
        getPayload: (): { itemId: string; nodeId: string }[] => {
          // dragging a non-selected item selects it alone (evaluated at threshold)
          if (!get(selected).has(path)) selected.set(new Set([path]));
          const cur: Set<string> = get(selected);
          const paths: string[] = cur.size > 0 ? Array.from(cur) : [path];
          draggedPaths = paths;
          focusNode.update(n => ({ ...n, path, isMovingNode: true }));
          return paths.map((p: string) => ({ itemId: p, nodeId: zoneId }));
        },
        onEnd: (): void => {
          draggedPaths = null;
          dragOverPath.set(null);
          focusNode.update(n => ({ ...n, isMovingNode: false }));
        },
      });
    },

    over(x: number, y: number): void {
      const target = targetFor(rowAt(x, y));
      dragOverPath.set((target !== null && validTarget(target)) ? target : null);
    },

    drop(x: number, y: number): void {
      const row: { path: string; type: string; rect: DOMRect } | null = rowAt(x, y);
      const target: string | null = targetFor(row);
      dragOverPath.set(null);
      if (target === null || !draggedPaths) return;
      // empty space has no row: the pointer stands in for it
      const rect: DOMRect = row?.rect ?? new DOMRect(x, y, 0, 0);
      for (const src of draggedPaths) {
        if (src === target) continue;
        if (!isValidDropTarget(src, target)) {
          refuse('Move refused', `"${twine.basename(src)}" cannot move into its own subfolder "${twine.basename(target)}"`);
          continue;
        }
        performMove(src, target, rect);
      }
    },

    leave(): void {
      dragOverPath.set(null);
    },
  };
}
