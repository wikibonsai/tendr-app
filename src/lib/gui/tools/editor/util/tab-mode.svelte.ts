/**
 * per-tab editor mode: the edit/live/preview choice one tab made, saved with
 * that tab's view state, so it holds across tab switches and restarts.
 * Setting the app default (`broadcastDefaultMode`) clears every tab's choice,
 * so every tab adopts the new default.
 *
 * Runes module (.svelte.ts); `useTabMode` must be called during component init
 */
import { onDestroy } from 'svelte';
import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';
import type { EditorMode, GlobalEditorMode } from '$lib/gui/state';
import { getGlobalEditorMode } from '$lib/gui/context';
import { clearViewStateField, getViewState } from '$lib/gui/tools/tool-state';
import { usePaneId, usePersistedViewState } from '$lib/gui/tools/tool-view-state.svelte';

/** the view-state field a tab's mode choice is saved under */
const MODE_FIELD: string = 'editorMode';
const MODES: EditorMode[] = ['edit', 'live', 'preview'];

export interface TabMode {
  /** this tab's own choice; undefined means it follows the default */
  readonly choice: EditorMode | undefined;
  choose: (next: EditorMode) => void;
}

/**
 * the tab mode of the caller's pane. Outside a pane (zen) the choice holds
 * for the mount only
 */
export function useTabMode(): TabMode {
  const globalEditorMode: Writable<GlobalEditorMode | null> = getGlobalEditorMode();
  const paneId: string | null = usePaneId();
  const saved: unknown = paneId ? getViewState(paneId)[MODE_FIELD] : undefined;
  if (saved !== undefined && !MODES.includes(saved as EditorMode)) {
    throw new Error(`saved editor mode "${String(saved)}" for tab "${paneId}" is not one of ${MODES.join(', ')}`);
  }
  let choice: EditorMode | undefined = $state(saved as EditorMode | undefined);
  if (paneId) usePersistedViewState(paneId, () => ({ [MODE_FIELD]: choice }));

  // only a broadcast made while this tab is mounted clears it here; one made
  // before it mounted already cleared its saved choice
  let seenSeq: number = get(globalEditorMode)?.seq ?? 0;
  const unsubscribe: () => void = globalEditorMode.subscribe((g: GlobalEditorMode | null): void => {
    if (g && g.seq !== seenSeq) {
      seenSeq = g.seq;
      choice = undefined;
    }
  });
  onDestroy(unsubscribe);

  return {
    get choice(): EditorMode | undefined { return choice; },
    choose: (next: EditorMode): void => { choice = next; },
  };
}

/**
 * make `target` the default for every tab: clear each tab's saved choice and
 * tell mounted tabs to drop theirs through the app's `globalEditorMode`
 */
export function broadcastDefaultMode(globalEditorMode: Writable<GlobalEditorMode | null>, target: EditorMode): void {
  clearViewStateField(MODE_FIELD);
  const seq: number = (get(globalEditorMode)?.seq ?? 0) + 1;
  globalEditorMode.set({ mode: target, seq });
}
