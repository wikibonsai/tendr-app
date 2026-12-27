/**
 * the editor's view-menu actions: Save and Reveal. The editor builds them once and lists
 * them under its item in the app's `customViewActions` store on mount, so only its own
 * pane's menu shows them; the remover it gets back takes them out again on destroy. A plain
 * factory, so the actions and their store round trip are unit-testable off-component
 */
import { twine } from '@wikibonsai/synth-core';

import type { ViewActionStore } from '$lib/gui/state';
import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';

export interface ViewActionDeps {
  /** save the open tab as ⌘S does (close-tab.ts saveTab): a tab flagged deleted saves a copy, any other saves through the store */
  save: () => Promise<void>;
  /** the open doc's path; undefined when the tab has no doc */
  docPath: () => string | undefined;
  closeMenu: () => void;
  /** show a path in the OS file manager (platform.shell.reveal) */
  reveal: (path: string) => Promise<void>;
  /** tell the user an action failed (toasts.fail) */
  fail: (title: string, error: unknown) => void;
}

export function createViewActions(deps: ViewActionDeps): ViewMenuAction[] {
  const saveAction: ViewMenuAction = {
    id: 'save',
    label: 'Save',
    handler: (): Promise<void> => {
      deps.closeMenu();
      return deps.save();
    },
  };
  const revealAction: ViewMenuAction = {
    id: 'reveal',
    label: REVEAL_LABEL,
    handler: async (): Promise<void> => {
      const path: string | undefined = deps.docPath();
      deps.closeMenu();
      if (!path) return;
      try { await deps.reveal(path); }
      catch (err) { deps.fail(`Could not reveal "${twine.basename(path)}"`, err); }
    },
  };
  return [saveAction, revealAction];
}

/** list the actions in the view menu of the pane hosting `itemId`; the returned function removes them again */
export function addViewActions(store: ViewActionStore, itemId: string, actions: ViewMenuAction[]): () => void {
  store.set(itemId, actions);
  return (): void => store.remove(itemId);
}
