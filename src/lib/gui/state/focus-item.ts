/**
 * the focus item: the item the active editor pane shows, derived from the layout and the
 * pane whose editor last held focus. Built per app in initApp and read from context
 */
import { derived } from 'svelte/store';
import type { Readable } from 'svelte/store';

import { createDeferred } from '$lib/gui/reactive/deferred';

export interface FocusItemDeps {
  /** the layout tree: each change re-reads the active pane's visible tab */
  layout: Readable<MultiplexNode>;
  /** the pane with this id in the current layout */
  findNode: (nodeId: string) => MultiplexNode | null;
  /** the pane whose editor last held focus */
  activeNodeIdWithEditor: Readable<string>;
}

export interface FocusItem {
  /** updates at once on nav: the editor, breadcrumbs, the tab bar and the status bar read it */
  focusItemId: Readable<string>;
  /**
   * the same id one idle tick later: the heavy contextual panes (Context, Outline, Knowtree,
   * Graph, FileTree) recompute after the editor paints (see ../reactive/deferred.ts)
   */
  deferredFocusItemId: Readable<string>;
}

export function createFocusItem(deps: FocusItemDeps): FocusItem {
  const focusItemId: Readable<string> = derived(
    [deps.activeNodeIdWithEditor, deps.layout],
    ([nodeId]: [string, MultiplexNode]): string => deps.findNode(nodeId)?.activeItemId ?? '',
  );
  return { focusItemId, deferredFocusItemId: createDeferred(focusItemId, '') };
}
