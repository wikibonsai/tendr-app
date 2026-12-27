/**
 * tool state — the runtime store for the state portion of the tool contract.
 *
 * A tool declares its state shape via `Tool.defaultState` (see tool-contract.ts); this
 * holds the live per-item instances of that state (scroll position, collapsed nodes, …),
 * persisted to disk via serializeViewStates/deserializeViewStates. The rest of the contract
 * (component, icon, title, commands) is managed by the ToolAdapter (tool-adapter.ts)
 */
import { log } from '$lib/system/logger';

const tlog = log.scope('tools');

// types

export interface ViewState {
  [key: string]: any;
}

// state management

const itemStates: Map<string, ViewState> = new Map();

/** get view state for an item. Returns default state if none exists */
export function getViewState(itemId: string): ViewState {
  if (!itemStates.has(itemId)) {
    itemStates.set(itemId, {});
  }
  return itemStates.get(itemId)!;
}

/**
 * scroll/collapse changes touch NO store the layout autosave watches ($multiplex /
 * $documents / $settings) — without this, registry writes only reach disk when
 * some OTHER activity triggers a dump, and the quit-path save is an async IPC
 * chain the closing window doesn't await. The page wires this to its debounced
 * layout save; writes made BY flushers during a dump don't re-request (loop)
 */
let persistRequester: (() => void) | null = null;
let dumping: boolean = false;

export function onViewStatePersistRequest(requester: (() => void) | null): void {
  persistRequester = requester;
}

/** update view state for an item (partial merge). Requests a (debounced) persist */
export function setViewState(itemId: string, partial: Partial<ViewState>): void {
  const current: ViewState = itemStates.get(itemId) || {};
  itemStates.set(itemId, { ...current, ...partial });
  if (!dumping) { persistRequester?.(); }
}

/** remove view state for an item (on tab close) */
export function removeViewState(itemId: string): void {
  itemStates.delete(itemId);
}

/** drop one field from every item's state (mounted or not). Requests a persist */
export function clearViewStateField(key: string): void {
  for (const [id, state] of itemStates) {
    if (key in state) {
      const { [key]: _dropped, ...rest } = state;
      itemStates.set(id, rest);
    }
  }
  if (!dumping) { persistRequester?.(); }
}

// persistence

/**
 * live tools register a flush callback that pushes their CURRENT state (scroll,
 * collapse, …) into the registry. serializeViewStates runs them before dumping:
 * an onDestroy-only save never fires on app quit (beforeunload dumps before any
 * component teardown), so without this every dump carries stale mount-time state
 */
const flushers: Set<() => void> = new Set();

/**
 * register a flush callback, run at every dump. Returns the unregister fn —
 * call it in the tool's onDestroy (alongside a final save)
 */
export function registerViewStateFlush(flush: () => void): () => void {
  flushers.add(flush);
  return () => flushers.delete(flush);
}

/** serialize all view states for saving to disk (flushing live tools first) */
export function serializeViewStates(): Record<string, ViewState> {
  dumping = true;
  try {
    for (const flush of flushers) {
      try {
        flush();
      } catch (e: unknown) {
        tlog.error('view-state flush failed; the dump continues without it:', e);
      }
    }
  } finally {
    dumping = false;
  }
  const result: Record<string, ViewState> = {};
  for (const [id, state] of itemStates) {
    if (Object.keys(state).length > 0) {
      result[id] = state;
    }
  }
  return result;
}

/**
 * one-time prefix renames for persisted `expandedRows` keys (saved prefix → current):
 * a renamed row key would otherwise drop the row's saved expand
 */
const ROW_KEY_PREFIX_RENAMES: Record<string, string> = {
  'integrate:': 'list:',
  'phase:': 'list:',
};

function migrateRowKey(key: string): string {
  for (const [from, to] of Object.entries(ROW_KEY_PREFIX_RENAMES)) {
    if (key.startsWith(from)) { return to + key.slice(from.length); }
  }
  return key;
}

/** restore view states from saved data */
export function deserializeViewStates(data: Record<string, ViewState>): void {
  itemStates.clear();
  for (const [id, state] of Object.entries(data)) {
    if (Array.isArray(state.expandedRows)) {
      itemStates.set(id, { ...state, expandedRows: state.expandedRows.map(migrateRowKey) });
    } else {
      itemStates.set(id, state);
    }
  }
}
