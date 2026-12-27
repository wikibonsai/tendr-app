/**
 * section (pane) ordering for the ContextPhase view (ContextPhase.svelte).
 *
 * Panes render top-to-bottom in this order: zombies → isolates → orphans → spurs.
 * Users can drag-reorder, and the chosen order is persisted in view state. Because
 * the order is persisted, changing the DEFAULT is invisible to anyone who already
 * has a (valid-permutation) order saved — so a version gate discards orders saved
 * under a prior default once, letting a new default take effect, while still
 * honoring reorders made under the current version. Bump PANE_ORDER_VERSION whenever
 * the default order changes
 */

/** default top-to-bottom section order */
export const PHASE_PANES: readonly string[] = ['zombies', 'isolates', 'orphans', 'spurs'];

/** bump when PHASE_PANES's default order changes (invalidates stale persisted orders) */
export const PANE_ORDER_VERSION = 2;

export interface SavedPaneState {
  paneOrder?: unknown;
  paneOrderV?: unknown;
}

/**
 * resolve the pane order to render: restore the saved order only if it was saved
 * under the current version AND is a valid permutation of `panes` (a stale/foreign
 * order — e.g. a ContextRefs order, or one saved under a prior default — would match
 * no section and render nothing). Otherwise fall back to the default `panes`
 */
export function resolvePaneOrder(
  panes: readonly string[],
  saved: SavedPaneState,
  version: number = PANE_ORDER_VERSION,
): string[] {
  const savedOrder: unknown = saved.paneOrder;
  const valid: boolean = saved.paneOrderV === version
                      && Array.isArray(savedOrder)
                      && savedOrder.length === panes.length
                      && savedOrder.every((p: unknown): boolean => typeof p === 'string' && panes.includes(p));
  return valid ? (savedOrder as string[]) : [...panes];
}
