/**
 * shared tree UI state — the core both trees compose.
 *
 * FileTree and Knowtree are both modeless multi-select trees; the selection
 * MODEL (the group, the shift-range anchor, and the plain/meta/shift select
 * operation) is identical between them. It lives here once so the two trees'
 * state factories (createFileTreeState / createKnowtreeState) build on a
 * single source instead of re-implementing it. The genuinely-divergent bits
 * (FileTree's focus cursor + fs mode-flags + folder-drag; Knowtree's cursor +
 * collapse + reorder-drag + rename/create) stay in each factory.
 *
 * The selection ALGORITHM (range/toggle/single) still lives in `tree-selection`;
 * this wraps it in the per-instance stores + anchor bookkeeping
 */

import { get, writable, type Writable } from 'svelte/store';
import { handleSelection } from './tree-selection';

export interface TreeSelectionModifiers {
  shift: boolean;
  meta: boolean;
}

export interface TreeSelection {
  /** the multi-select group */
  selected: Writable<Set<string>>;
  /**
   * the shift-range anchor — committed by non-shift selections, NEVER by hover
   * (so hovering a cell can't corrupt where a subsequent shift-range starts)
   */
  selectAnchor: Writable<string | null>;

  /**
   * shift-range (from the anchor, else `anchorFallback`), meta-toggle, or plain
   * single-select; commits a fresh anchor unless shift (which keeps it)
   */
  select(
    id: string,
    visibleIds: string[],
    modifiers: TreeSelectionModifiers,
    anchorFallback?: string | null,
  ): void;
  /**
   * clear the group only; the anchor is left untouched (callers that also want
   * the anchor dropped do so explicitly — the two trees differ here)
   */
  clearSelected(): void;
}

export function createTreeSelection(): TreeSelection {
  const selected: Writable<Set<string>> = writable(new Set());
  const selectAnchor: Writable<string | null> = writable(null);

  return {
    selected,
    selectAnchor,

    select(
      id: string,
      visibleIds: string[],
      modifiers: TreeSelectionModifiers,
      anchorFallback: string | null = null,
    ): void {
      const anchor: string | null = get(selectAnchor) ?? anchorFallback;
      const result = handleSelection(
        { selected: get(selected), lastSelected: anchor },
        id,
        visibleIds,
        modifiers,
      );
      selected.set(result.selected);
      if (!modifiers.shift) selectAnchor.set(id); // plain/meta commit a new anchor; shift keeps it
    },

    clearSelected(): void {
      selected.set(new Set());
    },
  };
}
