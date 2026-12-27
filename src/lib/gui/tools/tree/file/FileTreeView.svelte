<script lang='ts'>
  import type { Writable } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import { getDocuments, getMultiplex, getSettings, getNavigate, getPlatform, getSynth, getConfirm, getToasts, getFocusItem, getFsChanged, getFileOpBusy, getActiveNodeId, getActiveNodeIdWithEditor } from '$lib/gui/context';
// deferred: active-file highlight tracks a frame behind nav, off the critical path.
  import type { Busy } from '$lib/gui/state';
import { createFollowReplaced, createMarkDeleted } from '$lib/gui/state/auto-close';
import { getViewState, setViewState } from '$lib/gui/tools/tool-state';
import { delDestOf } from '$lib/gui/interact/del-dest';
import { createOverwrite } from '$lib/gui/interact/name-conflict';
import type { NameConflict } from '$lib/gui/interact/name-conflict';
import FileTree from './FileTree.svelte';
import { createTreeRename } from './rename';
import type { RenameOutcome } from './rename';
import type { RenameDetail } from './types';

  const documents = getDocuments();
  const multiplex = getMultiplex();
  const settings = getSettings();
  const confirm = getConfirm();
  const navigate = getNavigate();
  const platform = getPlatform();
  const synth = getSynth();
  const toasts = getToasts();
  const { deferredFocusItemId } = getFocusItem();
  const fsChanged: Writable<number> = getFsChanged();
  const fileOpBusy: Busy = getFileOpBusy();
  const activeNodeId: Writable<string> = getActiveNodeId();
  const activeNodeIdWithEditor: Writable<string> = getActiveNodeIdWithEditor();
  const { cmd } = synth;
  const markDeleted: (path: string) => void = createMarkDeleted({ documents, multiplex, settings });
  const overwriteOccupant = createOverwrite(synth, toasts.fail, (gone: NameConflict): void => markDeleted(gone.existingUri));

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  // snapshot the pane item id for persistence: runes props are LIVE getters —
  // by destroy-save time (tab switch / pane close) `activeItemId` already reads
  // as the NEXT item (or null), landing state under the wrong key.
  // svelte-ignore state_referenced_locally
  const itemId: string = activeItemId;

  // restore saved expanded paths from registry
  let savedState = getViewState(itemId);
  let initialExpandedPaths: string[] = savedState.expandedPaths || [];

  function handleStateChange(expandedPaths: string[]): void {
    setViewState(itemId, { expandedPaths });
  }

  // follow toggle (default on) — persisted per pane in the view-state registry
  let initialFollow: boolean = savedState.follow !== false;
  function handleFollowChange(follow: boolean): void {
    setViewState(itemId, { follow });
  }

  let activeDocPath = $derived($deferredFocusItemId && $documents[$deferredFocusItemId]?.path || '');

  async function handleOpen(detail: { path: string; name: string; content: string; newTab?: boolean }): Promise<void> {
    const { path, name, newTab } = detail;
    await navigate.openFilePath(path, name, { newTab: newTab || false });
  }

  function handleCreate(detail: { path: string; name: string; type: 'file' | 'folder' }): void {
    if (detail.type !== 'file') return;
    // I3: auto-open the newly created file (default on) — dest (active vs new tab) follows the
    // wikilink setting via navigate. openFilePath registers its own doc + tab. Off → the file
    // only lands in the tree; a doc lives behind a tab, so none is made
    if ($settings.autoOpenCreated !== false) {
      navigate.openFilePath(detail.path, detail.name, { focusEditor: true });
    }
    // index add is handled by fileOps.create (via the coordinated fs adapter)
  }

  // what a tree rename does to the vault, and what the tree does with the answer: rename.ts.
  // The vault work shows "renaming…" in the status bar once it runs past the busy delay; a
  // dialog waiting on the user does not
  const handleRename: (detail: RenameDetail) => Promise<RenameOutcome> = createTreeRename({
    cmd: {
      rename: (oldName: string, newName: string): Promise<unknown> => fileOpBusy.run('renaming…', (): Promise<unknown> => cmd.rename(oldName, newName)),
      move: (from: string, to: string): Promise<unknown> => fileOpBusy.run('renaming…', (): Promise<unknown> => cmd.move(from, to)),
    },
    indexReady: (): boolean => synth.caudex.isReady(),
    confirm,
    openExisting: async (uri: string): Promise<void> => {
      await navigate.openFilePath(uri, twine.basename(uri), { focusEditor: true });
    },
    isFolder: async (uri: string): Promise<boolean> => (await platform.fs.stat(uri)).isFolder,
    overwrite: overwriteOccupant,
    replaced: createFollowReplaced({ documents, multiplex, activeNodeId, activeNodeIdWithEditor }),
    notify: toasts.notify,
  });

  function handleDelete(detail: { path: string; name: string; type: string }): void {
    // a folder marks every doc under it; index remove is handled by fileOps.delete (via the coordinated fs adapter)
    markDeleted(detail.path);
  }
</script>

<FileTree
  paneItemId={activeItemId}
  rootPath={$settings.path}
  showHiddenFiles={$settings.showHiddenFiles}
  delDest={delDestOf($settings)}
  activeFilePath={activeDocPath}
  refreshSignal={$fsChanged}
  initialExpandedPaths={initialExpandedPaths}
  initialFollow={initialFollow}
  onstatechange={handleStateChange}
  onfollowchange={handleFollowChange}
  onopen={handleOpen}
  oncreate={handleCreate}
  onrename={handleRename}
  ondelete={handleDelete}
/>
