/**
 * active-node persistence, extracted from routes/+page.svelte. The "active node" is
 * the focused pane; `activeNodeIdWithEditor` tracks the last focused pane that held
 * an editor (so editor-targeted actions have somewhere to land). Both are mirrored to
 * localStorage across sessions.
 *
 * initApp builds the two stores and the page passes in its localStorage; this module
 * holds the load-time resolution (pure) and the write (thin), so both are testable
 */

export const ACTIVE_NODE_KEY: string = 'activeNodeId';
export const ACTIVE_NODE_WITH_EDITOR_KEY: string = 'activeNodeIdWithEditor';

/** the get/set surface of localStorage this module needs (injectable for tests) */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * which pane to activate on load: the stored active node if it still matches the live
 * first editor pane, else that first editor pane. null when there is no editor pane at
 * all (a graph/tree-only layout) — the caller leaves the current pointers untouched
 */
export function resolveActiveNode(storedId: string | null, firstEditorNodeId: string | null): string | null {
  if (!firstEditorNodeId) return null;
  return storedId && storedId === firstEditorNodeId ? storedId : firstEditorNodeId;
}

/** mirror the active-node pointers to `store` */
export function persistActiveNode(store: KeyValueStore, activeId: string, activeWithEditorId: string): void {
  store.setItem(ACTIVE_NODE_KEY, activeId);
  store.setItem(ACTIVE_NODE_WITH_EDITOR_KEY, activeWithEditorId);
}
