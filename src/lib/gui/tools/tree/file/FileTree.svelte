<script lang="ts" module>
  let feZoneSeq: number = 0;
</script>

<script lang='ts'>
  import type { FileEntry } from '$lib/system';
  import { trug, twine } from '@wikibonsai/synth-core';
  import type * as synthesis from '@wikibonsai/synth-core';
  import type { CaudexCore } from '@wikibonsai/synth-core';
  import type { FileSystemNode, FileTreeAction, RenameDetail } from './types';
  import { onMount, onDestroy } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { createFileTreeState } from './state';
  import { getPlatform, getFileOps, getSynth, getMultiplex, getConfirm, getToasts, getVaultConfig, getCaudexSignals, getDocuments, getIndexLogReveal, getActiveNodeId, getActiveNodeIdWithEditor, getDragDropIndicator } from '$lib/gui/context';
  import { createOverwrite } from '$lib/gui/interact/name-conflict';
  import { createFollowReplaced } from '$lib/gui/state/auto-close';
  import type { NameConflict } from '$lib/gui/interact/name-conflict';
  import TreeNameHint from '$lib/gui/tools/tree/TreeNameHint.svelte';
  import type { LogReveal } from '$lib/gui/state/log-reveal';
  import { coordFsAdapter } from './actions';

  const platform = getPlatform();
  const activeNodeId: Writable<string> = getActiveNodeId();
  const activeNodeIdWithEditor: Writable<string> = getActiveNodeIdWithEditor();
  const vaultConfig = getVaultConfig();
  const synth = getSynth();
  // re-read on every config load: an excluded row dims as soon as the scope changes. Before
  // a load synth holds the default scope, so the first listing after a reload never shows a
  // dot name the config keeps out
  let vaultScope: trug.VaultScope = $derived.by((): trug.VaultScope => {
    void $vaultConfig; // refresh when the vault config (re)loads
    return synth.config.vaultScope();
  });
  // the index status: a refusal or failed build lands on a structural revision; each copy of a
  // shared filename carries an error border, and the badge on the vault row counts and lists
  // them; while the index opens or rebuilds, the loader takes the badge's spot
  const caudexTreeRevision = getCaudexSignals().treeRevision;
  const caudexLoading = getCaudexSignals().loading;
  let indexError: string | null = $derived.by((): string | null => {
    const _trev = $caudexTreeRevision;
    return synth.caudex.indexError();
  });
  let duplicates: ReturnType<CaudexCore['duplicates']> = $derived.by((): ReturnType<CaudexCore['duplicates']> => {
    const _trev = $caudexTreeRevision;
    return synth.caudex.duplicates();
  });
  let dupUris: Set<string> = $derived(duplicateUris(duplicates));
  const confirm = getConfirm();
  const toasts = getToasts();
  const documents = getDocuments();
  const fileOps = getFileOps();
  const multiplex = getMultiplex();
  const indexLogReveal: LogReveal = getIndexLogReveal();
  // file mutations route through FileOps (marked writes → the watcher skips them,
  // index stays in sync); dir ops stay raw. Bypassing this caused the same class
  // of watcher-race bug as the zombie-nav fix.
  const coordFs = coordFsAdapter(platform.fs, fileOps, synth.cmd);
  // per-pane UI state (focus cursor, selection, context menu, drag-over) — rows and
  // the context menu subscribe via the single stable `treeState` prop; transitions live in
  // store.ts. Per-instance: two tree panes no longer share cursor/menu state.
  const treeState = createFileTreeState();
  const { focusNode, contextMenu, dragOverPath: feDragOverPath, selectAnchor, refusedHint } = treeState;
  import { createTreeListing } from './refresh';
  import type { TreeListing } from './refresh';
  import { createDebounced } from '$lib/gui/reactive/debounced';
  import ContextMenu, { type MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
  import FileTreeNode from './FileTreeNode.svelte';
  import { registerDragZone } from '$lib/gui/interact/dnd/pointer-drag';
  import { createFileDrag } from './drag';
  import { createFileDrop } from './drop';
  import { resolvePaneId, paneOwnsKeyboard } from '../tree-keyboard';
  import { registerViewStateFlush } from '$lib/gui/tools/tool-state';
  import VirtualTree from '$lib/gui/components/widget/virtual-tree/VirtualTree.svelte';
  import FileTreeToolbar from './FileTreeToolbar.svelte';
  import { duplicateUris } from './index-status';
  import Loader from '$lib/gui/components/element/Loader.svelte';
  import { treeToList, listToTree, expandToPath, collectExpandedPaths, restoreExpanded, setAllFoldersExpanded, vaultStatus } from './utils';
  import { createFileCommands } from './commands';
  import { createFileKeyboard } from './keyboard';
  import { ctxMenuItems, type FileCtxAction } from './ctx-menu';
  import { log } from '$lib/system/logger';

  
  interface Props {
    /** this tool's multiplex tab id — used to tell if our pane owns the keyboard. */
    paneItemId?: string;
    rootPath?: string;
    showHiddenFiles?: boolean;
    /** where a delete sends the file, as the "When a file is deleted" setting says */
    delDest?: synthesis.DelDest;
    activeFilePath?: string;
    refreshSignal?: number;
    initialExpandedPaths?: string[];
    initialFollow?: boolean;
    onstatechange?: (expandedPaths: string[]) => void;
    onfollowchange?: (follow: boolean) => void;
    onopen?:   (detail: { path: string; name: string; content: string; newTab?: boolean }) => void;
    oncreate?: (detail: { path: string; name: string; type: 'file' | 'folder' }) => void;
    onrename?: (detail: RenameDetail) => void | boolean | 'retry' | 'refused' | Promise<void | boolean | 'retry' | 'refused'>;
    ondelete?: (detail: { path: string; name: string; type: string }) => void;
    onreveal?: (detail: { path: string }) => void;
  }

  let {
    paneItemId = '',
    rootPath = '',
    showHiddenFiles = false,
    delDest = 'trash',
    activeFilePath = '',
    refreshSignal = 0,
    initialExpandedPaths = [],
    initialFollow = true,
    onstatechange,
    onfollowchange,
    onopen,
    oncreate,
    onrename,
    ondelete,
    onreveal,
  }: Props = $props();

  let treeWrapper: HTMLDivElement | undefined = $state();
  const stateSave = createDebounced(300);

  /** Push expanded paths + scroll to the view state registry NOW. The scroller is
   *  VirtualTree's `.vtree` (bound as feScrollEl) — the `.file-tree-container`
   *  wrapper is overflow:hidden and always reads scrollTop 0. */
  function saveStateNow(): void {
    // pre-load flush (autosave firing before the first listing lands) — saving now
    // would clobber the SAVED expansion with an empty tree's
    if (!fileTree) return;
    const expandedPaths: string[] = Array.from(collectExpandedPaths(fileTree));
    onstatechange?.(expandedPaths);
  }

  /** Debounced save (scroll events, expand/collapse churn). */
  function saveState(): void {
    stateSave.schedule(saveStateNow);
  }
  // registry dumps (autosave/quit) pull the CURRENT state — the debounce alone
  // loses anything inside its 300ms window on quit (see tool-state.ts)
  const unregisterFlush: () => void = registerViewStateFlush(saveStateNow);

  // follow: when on, reveal + select the active file as you navigate
  // seeds from the initial prop; follow is owned locally after mount
  // svelte-ignore state_referenced_locally
  let follow: boolean = $state(initialFollow);
  function toggleFollow(): void {
    follow = !follow;
    onfollowchange?.(follow);
  }


  // modeless: selection clears on open-a-file and on empty-background click
  function clearFeSelection(): void {
    treeState.clearSelection();
  }

  function handleFeSelect(path: string, event: { shift: boolean; meta: boolean }): void {
    const visiblePaths = fileTree ? treeToList(fileTree).map(n => n.path) : [];
    // the range anchor seeds from the active file so shift-click works even with
    // nothing explicitly selected (opening a file clears the selection + anchor).
    treeState.select(path, visiblePaths, event, activeFilePath || null);
  }

  function updateCollapseState(): void {
    // called by child nodes when expand/collapse state changes
    // (reserved for future use — e.g. toggle-all icon state)
  }

  // owner-side expand toggle: the row calls ontoggle, FileTree flips `expanded`
  // on its own $state tree (a row must not mutate its fileNode prop).
  function toggleExpanded(node: FileSystemNode): void {
    node.expanded = !node.expanded;
    updateCollapseState();
  }

  let idCounter: number = 0;
  function genId(): string {
    return `fe-${++idCounter}`;
  }

  let fileTree: FileSystemNode | null = $state(null);

  // Flattened, windowable rows: the visible tree (respecting each folder's `.expanded`)
  // as one linear list, each row carrying its depth. VirtualTree windows this so DOM
  // cost tracks the viewport, not the file count (mirrors Knowtree). A create/rename
  // placeholder is a real node in fileTree, so it flattens in naturally (no synthetic row).
  type FeRow = { node: FileSystemNode; depth: number };
  let visibleRows = $derived.by((): FeRow[] => {
    const rows: FeRow[] = [];
    const walk = (node: FileSystemNode, depth: number): void => {
      rows.push({ node, depth });
      if (node.type === 'folder' && node.expanded && node.children) {
        for (const c of node.children) walk(c, depth + 1);
      }
    };
    if (fileTree?.children) { for (const c of fileTree.children) walk(c, 0); }
    return rows;
  });

  // bound from VirtualTree — reveal an off-window row (keyboard nav / follow); and the
  // scroll container (for future scroll persistence, mirroring Knowtree).
  let feScrollToKey: (key: string) => void = $state(() => {});
  let feScrollEl: HTMLDivElement | undefined = $state();

  /** Trigger Svelte reactivity by shallow-cloning the tree root. */
  function invalidateTree(): void {
    treeRefresh.edited();
    if (fileTree) {
      fileTree = { ...fileTree } as FileSystemNode;
      saveState();
      updateCollapseState();
    }
  }

  // vault commands — create / rename / move / delete / open live in commands.ts (the
  // file-tree's handlers for the shared cmds.ts vocabulary). This component just
  // wires them to the live tree + the reactivity kick and forwards the app callbacks.
  const commands = createFileCommands({
    coordFs,
    rawFs: platform.fs,
    takenName: fileOps.takenName,
    syncExternal: fileOps.syncExternal,
    path: platform.path,
    createDoc: fileOps.createDoc,
    read: (uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }),
    reveal: platform.shell.reveal,
    confirm,
    delDest: (): synthesis.DelDest => delDest,
    unsavedAt: documents.unsavedAt,
    fail: toasts.fail,
    // the occupant's open tabs learn it left as a tree delete tells them
    overwriteOccupant: createOverwrite(synth, toasts.fail, (gone: NameConflict): void => ondelete?.({
      path: gone.existingUri,
      name: twine.basename(gone.existingUri),
      type: gone.folder ? 'folder' : 'file',
    })),
    replaced: createFollowReplaced({ documents, multiplex, activeNodeId, activeNodeIdWithEditor }),
    treeState,
    getTree: () => fileTree,
    invalidate: invalidateTree,
    genId,
    callbacks: {
      onopen:   (d) => onopen?.(d),
      oncreate: (d) => oncreate?.(d),
      onrename: (d) => onrename?.(d),
      ondelete: (d) => ondelete?.(d),
      onreveal: (d) => onreveal?.(d),
    },
  });

  // init

  // expansion walks (collect/restore/set-all) live in utils.ts; these wrap the bulk
  // toggles with the reactivity kick. collapse keeps the vault root itself open.
  function collapseAllFolders(): void {
    if (!fileTree) return;
    setAllFoldersExpanded(fileTree, false);
    fileTree.expanded = true;
    invalidateTree();
    updateCollapseState();
  }

  function expandAllFolders(): void {
    if (!fileTree) return;
    setAllFoldersExpanded(fileTree, true);
    invalidateTree();
    updateCollapseState();
  }


  let isFirstLoad: boolean = true;

  function applyListing(fileEntries: FileEntry[]): void {
    if (!rootPath) return;
    // preserve expanded state across refresh
    let expandedPaths: Set<string> = collectExpandedPaths(fileTree);
    // on first load, use saved paths from registry
    if (isFirstLoad && initialExpandedPaths.length > 0) {
      expandedPaths = new Set(initialExpandedPaths);
      isFirstLoad = false;
    }
    const root: FileSystemNode = {
      path: rootPath,
      name: twine.basename(rootPath),
      type: 'folder',
      children: listToTree(fileEntries, showHiddenFiles ? null : trug.compileVaultScope(vaultScope, rootPath)),
      expanded: true,
    };
    // restore previously expanded directories
    if (expandedPaths.size > 0) {
      restoreExpanded(root, expandedPaths);
    }
    fileTree = root;
  }

  // one listing at a time: the fs bumps that land during a listing fold into one more after it,
  // and a listing older than an in-place change to the tree is dropped (refresh.ts)
  const treeRefresh: TreeListing = createTreeListing({
    list: (): Promise<FileEntry[]> => (rootPath ? platform.fs.listDirEntries(rootPath) : Promise.resolve([])),
    apply: applyListing,
    failed: (err: unknown): void => log.scope('filetree').error('failed to load file tree:', err),
  });

  onMount(() => {
    treeState.resetFocus();
    void treeRefresh.request();
  });

  // auto-refresh on window focus
  let unlistenFocus: (() => void) | null = null;
  onMount(async () => {
    unlistenFocus = await platform.window.onFocusChanged((focused: boolean): void => {
      if (focused) void treeRefresh.request();
    });
  });
  onDestroy(() => {
    unlistenFocus?.();
    unregisterFlush();
    stateSave.cancel();
    saveStateNow();
  });

  // react to prop changes
  // prev-tracker seeded from the initial prop; the effect below diffs against it
  // svelte-ignore state_referenced_locally
  let prevShowHidden: boolean = $state(showHiddenFiles);
  $effect(() => {
    if (showHiddenFiles !== prevShowHidden) {
      prevShowHidden = showHiddenFiles;
      void treeRefresh.request();
    }
  });

  // a config load re-prunes the tree: a plain let (not $state), so the effect tracks the scope alone
  // svelte-ignore state_referenced_locally
  let prevVaultScope: trug.VaultScope = vaultScope;
  $effect(() => {
    if (vaultScope !== prevVaultScope) {
      prevVaultScope = vaultScope;
      void treeRefresh.request();
    }
  });

  // prev-tracker seeded from the initial prop; the effect below diffs against it
  // svelte-ignore state_referenced_locally
  let prevRootPath: string = $state(rootPath);
  $effect(() => {
    if (rootPath !== prevRootPath) {
      prevRootPath = rootPath;
      void treeRefresh.request();
    }
  });

  // refresh when external file ops happen (e.g. zombie file creation)
  // prev-tracker seeded from the initial prop; the effect below diffs against it
  // svelte-ignore state_referenced_locally
  let prevRefreshSignal: number = $state(refreshSignal);
  $effect(() => {
    if (refreshSignal !== prevRefreshSignal) {
      prevRefreshSignal = refreshSignal;
      void treeRefresh.request();
    }
  });

  // auto-follow active file (only when following + in nav mode)
  let prevActiveFilePath: string = $state('');
  $effect(() => {
    if (follow && activeFilePath && activeFilePath !== prevActiveFilePath && fileTree) {
      prevActiveFilePath = activeFilePath;
      if (expandToPath(fileTree, activeFilePath)) {
        $focusNode = {
          ...$focusNode,
          path: activeFilePath,
          name: twine.basename(activeFilePath),
          type: 'file',
        };
        invalidateTree();
      }
    }
  });

  // reveal a file the index log names: expand its folders and move the cursor onto it
  // (VirtualTree scrolls to the cursor row)
  function revealPath(path: string): void {
    if (!fileTree || !expandToPath(fileTree, path)) return;
    $focusNode = { ...$focusNode, path, name: twine.basename(path), type: 'file' };
    invalidateTree();
  }

  // select the vault root (click the tree's root name) — makes root-create easy: with
  // root focused, "New file" / "New folder" create at the root (see resolveCreateParentPath).
  function selectRoot(): void {
    if (!fileTree) return;
    // persistent selection of the root (mirrors Knowtree): the anchor is NOT moved by
    // hover, so the root stays selected until a click elsewhere commits a new anchor.
    treeState.clearSelection();
    treeState.selectAnchor.set(fileTree.path);
    treeState.cursorTo({ path: fileTree.path, name: fileTree.name, type: 'folder' });
  }

  // context menu (empty space)

  function openContextMenuOnEmptySpace(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (fileTree) {
      treeState.cursorTo({ path: fileTree.path, name: fileTree.name, type: 'folder' });
    }
    treeState.openContextMenu(
      { path: fileTree?.path || rootPath, name: fileTree?.name || '', type: 'folder' },
      event.clientX,
      event.clientY,
    );
  }

  // event dispatch

  // drag and drop — the wiring lives in drag.ts (row resolution, the self/descendant
  // guard, the selection-aware payload); this registers the one zone over the tree and
  // routes a drop to the move command.
  const feZoneId: string = 'file-tree:' + (++feZoneSeq);
  const drag = createFileDrag({
    zoneId: feZoneId,
    treeState,
    performMove: (sourcePath, targetPath, rect) => commands.performMove({ sourcePath, targetPath, rect }),
    refuse: toasts.notify,
    getRootPath: () => fileTree?.path ?? rootPath,
    indicator: getDragDropIndicator(),
  });

  $effect(() => registerDragZone(feZoneId, {
    kinds: ['file-node'],
    over: drag.over,
    drop: drag.drop,
    leave: drag.leave,
  }));

  // files dropped from outside the app (Finder) arrive as the webview's HTML drop; drop.ts
  // resolves the folder under the pointer and routes the copy to the drop command.
  const fileDrop = createFileDrop({
    treeState,
    getRootPath: () => fileTree?.path ?? rootPath,
    dropFiles: (files, targetPath, rect) => commands.dropFiles({ files, targetPath, rect }),
    refuse: toasts.notify,
  });

  function handler(detail: FileTreeAction | Record<string, string>): void {
    const d = detail as FileTreeAction & { nodePath?: string; nodeName?: string; nodeType?: string };
    if (d.nodePath) {
      $focusNode = {
        ...$focusNode,
        path: d.nodePath,
        name: d.nodeName || '',
        type: (d.nodeType as 'file' | 'folder') || 'folder',
        isRenamingNode: (d.type === 'startRenameNode')
      };
    }

    switch (d.type) {
      case 'openFile':             commands.openFile(d as { path: string; name: string }); break;
      case 'startCreateNewFolder': commands.startCreateNode('folder'); break;
      case 'startCreateNewFile':   commands.startCreateNode('file'); break;
      case 'cancelCreateNewFolder':
      case 'cancelCreateNewFile':  commands.cancelCreateNode(); break;
      case 'createNewFolder':
      case 'createNewFile':        commands.confirmCreateNode(d as { path: string; name: string }); break;
      case 'startRenameNode':      commands.startRenameNode(); break;
      case 'cancelRenameNode':     commands.cancelRenameNode(); break;
      case 'renameNode':           commands.renameNode(d as { path: string; newName: string }); break;
      case 'performMove':          commands.performMove(d as { sourcePath: string; targetPath: string }); break;
      case 'startDeleteNode':      commands.startDeleteNode(d as { nodePath: string; nodeName: string; nodeType: string }); break;
      case 'reveal':               commands.reveal(d as { nodePath: string; nodeType: string }); break;
      default: log.scope('filetree').warn('unknown action type:', (d as { type: string }).type);
    }
  }

  // context-menu items (ctx-menu.ts decides what a row and the vault root offer). Each
  // entry re-dispatches through `handler` (shared with the node rows), carrying the
  // right-clicked node's path/name/type from the store.
  let feCtxItems: MenuEntry[] = $derived.by(() => {
    const m = $contextMenu;
    const nodePath: string = m.nodePath ?? '';
    const nodeName: string = m.nodeName ?? '';
    const nodeType: string = m.nodeType ?? '';
    const act = (type: FileCtxAction): void => handler({ type, nodePath, nodeName, nodeType });
    return ctxMenuItems({ path: nodePath, type: nodeType }, fileTree?.path ?? rootPath, act);
  });

  // keyboard navigation

  // this tool's multiplex pane id (recomputed when the tree changes) — see Knowtree
  // for the rationale. Gating arrow-nav on the app's active pane (not fragile DOM
  // focus) is what makes the Cmd+Alt+Shift+Arrow "focus view" shortcut work.
  const myPaneId = $derived.by(() => {
    const _tree = $multiplex;   // subscribe so this re-derives on multiplex updates
    return resolvePaneId(multiplex, paneItemId);
  });

  function ownsKeyboard(): boolean {
    return paneOwnsKeyboard($activeNodeId, myPaneId, treeWrapper);
  }

  // window-level key gate + apply step live in keyboard.ts; the reactive/service reads
  // (confirm-open, pane ownership, the scroller) are passed in as accessors.
  const keyboard = createFileKeyboard({
    treeState,
    commands,
    getTree: () => fileTree,
    invalidate: invalidateTree,
    scrollToKey: (key) => feScrollToKey(key),
    isConfirmOpen: () => $confirm.open,
    ownsKeyboard,
  });

</script>

<svelte:window onkeydown={keyboard.handleWindowKeydown} />

<ContextMenu
  open={$contextMenu.visible}
  x={$contextMenu.position.x}
  y={$contextMenu.position.y}
  items={feCtxItems}
  onclose={() => treeState.closeContextMenu()}
/>

<!-- arrow-nav handled at window level, gated to the owning pane (ownsKeyboard) —
     see handleWindowKeydown; the wrapper stays tabindex-focusable for the click path. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="file-tree-wrapper" tabindex="0" bind:this={treeWrapper}>
  <FileTreeToolbar
    rootName={fileTree?.name || ''}
    rootPath={fileTree?.path || ''}
    rootSelected={!!fileTree && $selectAnchor === fileTree.path}
    follow={follow}
    ontogglefollow={toggleFollow}
    onexpandall={expandAllFolders}
    oncollapseall={collapseAllFolders}
    oncreatefolder={() => commands.startCreateNode('folder')}
    oncreatefile={() => commands.startCreateNode('file')}
    onselectroot={selectRoot}
    onrootcontextmenu={openContextMenuOnEmptySpace}
    loading={$caudexLoading}
    error={indexError}
    {duplicates}
    onreveal={revealPath}
    logReveal={indexLogReveal}
  />
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="file-tree-container hide-scrollbar"
       class:root-drop-over={!!fileTree && $feDragOverPath === fileTree.path}
       data-drag-zone={feZoneId}
       onclick={clearFeSelection}
       oncontextmenu={openContextMenuOnEmptySpace}
       ondragover={fileDrop.over}
       ondrop={fileDrop.drop}
       ondragleave={fileDrop.leave}>
    {#if fileTree && fileTree.children}
      <VirtualTree
        items={visibleRows}
        getKey={(r) => r.node.path}
        activeKey={$focusNode.path || activeFilePath || null}
        estimateSize={24}
        bind:scrollToKey={feScrollToKey}
        bind:scrollEl={feScrollEl}
      >
        {#snippet row(r, _i)}
          {@const status = vaultStatus(r.node.path, vaultScope, rootPath)}
          <FileTreeNode fileNode={r.node} level={r.depth} {activeFilePath} excluded={status === 'excluded'} hidden={status === 'hidden'} duplicate={dupUris.has(r.node.path)} {treeState} onaction={handler} onselect={handleFeSelect} ontoggle={() => toggleExpanded(r.node)} onhandlepress={drag.armHandlePress} />
        {/snippet}
      </VirtualTree>
    {:else if !fileTree}
      <Loader />
    {/if}
  </div>
</div>

{#if $refusedHint}
  <TreeNameHint text={$refusedHint.text} rect={$refusedHint.rect} />
{/if}

<style>
  .file-tree-wrapper {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    outline: none;
  }

  .file-tree-container {
    flex: 1;
    min-height: 0;        /* let the flex child shrink so VirtualTree scrolls internally */
    width: 100%;
    /* horizontal padding lives on the rows (.node-content) so their washes bleed to the pane edge */
    padding: 10px 0;
    white-space: nowrap;
    overflow: hidden;     /* VirtualTree (.vtree) owns the scroll now */
  }

  /* dragging over the empty area below the rows = drop into the vault root; the whole
     list area lights up (there's no root ROW to highlight, unlike a folder target). */
  .file-tree-container.root-drop-over {
    outline: 2px solid var(--wb-hover-color);
    outline-offset: -2px;
    border-radius: 6px;
    background-color: color-mix(in srgb, var(--wb-hover-color) 12%, transparent);
  }

</style>
