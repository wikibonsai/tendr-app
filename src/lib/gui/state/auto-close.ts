/**
 * I3 — auto-close deleted files.
 *
 * When a file open in a tab is deleted (on disk or via the file tree) the app flags its
 * document `isDeleted`. With the `autoCloseDeleted` setting on, its tab(s) close instead of
 * lingering behind the "deleted" banner. This module is the PURE decision — which open
 * documents are eligible — so the reactive close (a multiplex effect) has nothing to test.
 *
 * DATA SAFETY: a DIRTY deleted doc (unsaved edits, its file gone) is NEVER auto-closed — it
 * keeps the banner + the "save a copy?" prompt so the edits aren't silently lost. Auto-close
 * only reaps clean tombstones
 */
import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';

import type { DocumentsStore, MultiplexStore, SettingsStore } from '$lib/gui/context';
import type { CloseItemOpts } from '$lib/gui/multiplex/store';

export interface AutoCloseDoc {
  isDeleted?: boolean;
  isDirty?: boolean;
}

/**
 * the itemIds whose backing file was deleted while open and are safe to auto-close: only when
 * the setting is on, only clean (non-dirty) docs. Empty when the setting is off
 */
export function itemsToAutoClose(
  docs: Record<string, AutoCloseDoc>,
  autoCloseDeleted: boolean,
): string[] {
  if (!autoCloseDeleted) return [];
  return Object.entries(docs)
               .filter(([, doc]) => doc.isDeleted === true && doc.isDirty !== true)
               .map(([id]) => id);
}

/**
 * the multiplex/documents ops the sweep needs — passed explicitly so this stays a plain,
 * synchronous call with no store subscriptions
 */
export interface AutoCloseTabsDeps {
  autoCloseDeleted: boolean;
  /** current documents snapshot (get(documents)) — read ONCE by the caller, not subscribed */
  docs: Record<string, AutoCloseDoc>;
  findNodeWithItem: (itemId: string) => { id: string } | null;
  /** close the tab with the options the sweep passes (multiplex.rmItem) */
  rmItem: (nodeId: string, itemId: string, opts: CloseItemOpts) => void;
}

/**
 * close the tabs whose backing file was just deleted (clean docs only, setting on). A tab
 * closes for no reopen: its file is gone, so its doc goes with it (as createFollowReplaced
 * closes). Call this IMPERATIVELY at the delete trigger site — right after a delete marks
 * docs `isDeleted`.
 *
 * NEVER call this from an `$effect`: it writes multiplex + documents, and an effect that also
 * reads them is the read-write cycle that throws `effect_update_depth_exceeded`. A one-shot
 * call at the event source has no such cycle. Returns the closed count
 */
export function autoCloseDeletedTabs(deps: AutoCloseTabsDeps): number {
  const ids: string[] = itemsToAutoClose(deps.docs, deps.autoCloseDeleted);
  if (ids.length === 0) return 0;
  for (const itemId of ids) {
    const node = deps.findNodeWithItem(itemId);
    if (node) deps.rmItem(node.id, itemId, { reopen: false });
  }
  return ids.length;
}

/** the stores a delete reaches: the docs it flags, the tabs it may close, and the setting that says whether */
export interface DeletedStores {
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  settings: SettingsStore;
}

/**
 * the one step every delete of an open file runs, whether the app made it (the tree's Delete, a
 * taken name's Overwrite) or the watcher saw it: flag the docs at or under the path deleted, so
 * no save writes them and opening the path skips them; let go of the closed tabs now flagged
 * whose text is saved (nothing to reopen, see multiplex dropUnreopenable); then close the clean
 * tabs when the setting is on, as autoCloseDeletedTabs closes them. A one-shot at the delete: it
 * reads the snapshot AFTER the flag and writes multiplex + documents once, so it never runs from
 * an `$effect` (see autoCloseDeletedTabs)
 */
export function createMarkDeleted(stores: DeletedStores): (path: string) => void {
  return (path: string): void => {
    stores.documents.markDeletedByPath(path);
    stores.multiplex.dropUnreopenable();
    autoCloseDeletedTabs({
      autoCloseDeleted: get(stores.settings).autoCloseDeleted === true,
      docs: get(stores.documents),
      findNodeWithItem: (id: string): { id: string } | null => {
        const node: { id: string } | null = stores.multiplex.findNodeWithItem(id);
        return node ? { id: node.id } : null;
      },
      rmItem: (nodeId: string, itemId: string, opts: CloseItemOpts): void => stores.multiplex.rmItem(nodeId, itemId, opts),
    });
  };
}

/**
 * the stores an Overwrite's landing reaches: the docs that follow it, the tabs it may close, and
 * the focus pointers a closed active tab hands to the landed file's tab (see init.ts)
 */
export interface ReplacedStores {
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  /** the focused pane */
  activeNodeId: Writable<string>;
  /** the last focused pane that held an editor: the focus item follows it */
  activeNodeIdWithEditor: Writable<string>;
}

/**
 * the step after a taken name's Overwrite lands: the clean tabs on the overwritten file, or on
 * the files inside an overwritten folder, show the file at the same place under `landed`
 * (documents.followReplaced). When that file already has a tab of its own (the moved or renamed
 * note's, or the one a link just opened), they close instead, so one file keeps one tab. A tab
 * closed this way is kept for no reopen: its file is gone, so its doc goes with it. When the
 * closed tab was its pane's active one, the landed file's tab becomes the active, focused tab
 * in its own pane, as opening the file would make it. A tab with unsaved edits keeps them,
 * flagged deleted, as the delete left it. A one-shot at the landing, never from an `$effect`
 * (see autoCloseDeletedTabs)
 */
export function createFollowReplaced(stores: ReplacedStores): (occupant: string, landed: string) => Promise<void> {
  return async (occupant: string, landed: string): Promise<void> => {
    for (const { id, landedId } of await stores.documents.followReplaced(occupant, landed)) {
      const node: MultiplexNode | null = stores.multiplex.findNodeWithItem(id);
      if (!node) continue;
      const wasActive: boolean = node.activeItemId === id;
      stores.multiplex.rmItem(node.id, id, { reopen: false });
      if (!wasActive) continue;
      const landedNode: MultiplexNode | null = stores.multiplex.findNodeWithItem(landedId);
      if (!landedNode) continue;
      stores.multiplex.setActiveItem(landedNode.id, landedId);
      stores.activeNodeIdWithEditor.set(landedNode.id);
      stores.activeNodeId.set(landedNode.id);
    }
  };
}
