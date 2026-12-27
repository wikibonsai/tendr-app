/**
 * shared tree keyboard-ownership helpers — used by the file tree and the knowtree.
 *
 * Arrow-nav lives at the window level (so a background tree can't hijack arrows meant
 * for the editor/graph) but must be GATED to the pane that owns the keyboard. "Owns"
 * is two independent signals, EITHER sufficient — DOM focus alone proved too fragile
 * to hold through reactive re-renders:
 *   1. this pane is the app's focused pane (activeNodeId === myPaneId), set reliably by
 *      the Cmd+Alt+Shift+Arrow "focus view" shortcut (focusPane), whose wrapper .focus()
 *      doesn't survive reactive churn;
 *   2. our DOM subtree holds focus — covers a cell-click, which stopPropagation()s and
 *      so never reaches the pane's syncActive → activeNodeId isn't updated.
 *
 * Both trees re-implemented this identically; it lives here once. The pure signature
 * (no store/rune access) keeps it unit-testable — the component supplies the reactive
 * values (the activeNodeId store, the myPaneId derive, the wrapper ref)
 */

/** the multiplex surface these helpers need: locate the pane node holding an item */
export interface PaneLocator {
  findNodeWithItem(itemId: string): { id: string } | null;
}

/** this tool's multiplex pane-node id, or null — used to gate arrow-nav to the owner */
export function resolvePaneId(multiplex: PaneLocator, itemId: string): string | null {
  return itemId ? (multiplex.findNodeWithItem(itemId)?.id ?? null) : null;
}

/** does this pane own keyboard arrow-nav right now? (see the file header for the two signals) */
export function paneOwnsKeyboard(
  activeNodeId: string | null,
  myPaneId: string | null,
  wrapperEl: HTMLElement | undefined | null,
): boolean {
  if (activeNodeId && myPaneId && activeNodeId === myPaneId) return true;
  const ae: Element | null = typeof document !== 'undefined' ? document.activeElement : null;
  return !!(ae && wrapperEl && wrapperEl.contains(ae));
}

/**
 * a focused form control (or contentEditable) keeps its own key handling — don't let
 * the tree hijack Space/Enter while the user is typing in it (e.g. a settings checkbox)
 */
export function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag: string = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true;
}
