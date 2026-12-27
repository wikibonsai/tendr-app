/**
 * shared tree selection logic.
 *
 * Used by Knowtree and FileTree (both modeless) for multi-select:
 * shift-range, cmd-toggle, plain-single, and clear
 */

export interface SelectionState {
  selected: Set<string>;
  lastSelected: string | null;
}

export interface SelectionResult {
  selected: Set<string>;
  lastSelected: string | null;
}

/**
 * handle a click on item `id` in edit mode; `visibleIds` is the ordered list of visible
 * item ids a shift-range spans
 *
 * @returns updated selection state
 */
export function handleSelection(
  current: SelectionState,
  id: string,
  visibleIds: string[],
  modifiers: { shift: boolean; meta: boolean },
): SelectionResult {
  // shift-click: range select from lastSelected to id
  if (modifiers.shift) {
    if (!current.lastSelected) return current;
    const startIdx = visibleIds.indexOf(current.lastSelected);
    const endIdx = visibleIds.indexOf(id);
    if (startIdx !== -1 && endIdx !== -1) {
      const from = Math.min(startIdx, endIdx);
      const to = Math.max(startIdx, endIdx);
      const newSelected = new Set(current.selected);
      for (let i = from; i <= to; i++) {
        newSelected.add(visibleIds[i]);
      }
      return { selected: newSelected, lastSelected: current.lastSelected };
    }
    return current;
  }

  // cmd/ctrl-click: toggle individual item
  if (modifiers.meta) {
    const newSelected = new Set(current.selected);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    return { selected: newSelected, lastSelected: id };
  }

  // plain click: single select
  return { selected: new Set([id]), lastSelected: id };
}

/** clear the selection entirely (modeless trees: on open-a-file or background-click) */
export function clearSelection(): SelectionResult {
  return { selected: new Set(), lastSelected: null };
}
