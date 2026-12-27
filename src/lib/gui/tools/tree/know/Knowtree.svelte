<script lang='ts'>
  import { kernel } from '@wikibonsai/synth-core';
  import { getCaudexSignals, getDocuments, getSettings, getNavigate, getFileOps, getHover, getMultiplex, getConfirm, getSynth, getToasts, getFocusItem, getSidebars, getIndexLogReveal, getKnowtreeLogReveal, getActiveNodeId, getActiveNodeIdWithEditor, getDragDropIndicator } from '$lib/gui/context';
  import { createOverwrite } from '$lib/gui/interact/name-conflict';
  import type { NameConflict } from '$lib/gui/interact/name-conflict';
  import { createFollowReplaced, createMarkDeleted } from '$lib/gui/state/auto-close';
  import TreeRenameInput from '$lib/gui/tools/tree/TreeRenameInput.svelte';
  import TreeNameHint from '$lib/gui/tools/tree/TreeNameHint.svelte';
  import { DBL_CLICK_MS } from '$lib/gui/interact/wikilinks';
  // deferred: follow/highlight/scroll-to-active runs off the nav critical path (activeNodeId,
  // used for pane-focus detection, stays immediate). See reactive/deferred.ts.
  import type { Sidebars } from '$lib/gui/state';
  import type { LogReveal } from '$lib/gui/state/log-reveal';
  import type { Writable } from 'svelte/store';
  import { usePersistedViewState } from '$lib/gui/tools/tool-view-state.svelte';
  import { wikirefs } from '@wikibonsai/synth-core';
  import { twine } from '@wikibonsai/synth-core';
  import { INDEX_REFUSED, awaitsIndex, readTree } from './read';
  import type { IndexStatus, TreeNode, TreeRead } from './read';

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const documents = getDocuments();
  const settings = getSettings();
  const confirm = getConfirm();
  const hover = getHover();
  const navigate = getNavigate();
  const fileOps = getFileOps();
  const multiplex = getMultiplex();
  const markDeleted: (path: string) => void = createMarkDeleted({ documents, multiplex, settings });
  const sidebars: Sidebars = getSidebars();
  const indexLogReveal: LogReveal = getIndexLogReveal();
  const knowtreeLogReveal: LogReveal = getKnowtreeLogReveal();
  const activeNodeId: Writable<string> = getActiveNodeId();
  const activeNodeIdWithEditor: Writable<string> = getActiveNodeIdWithEditor();
  const { deferredFocusItemId } = getFocusItem();
  import { createKnowtreeDrag } from './drag';
  import { createKnowtreeState, resolveCreateTarget } from './state';
  import { createKnowtreeCommands } from './commands';
  import { resolvePaneId, paneOwnsKeyboard } from '../tree-keyboard';
  import { createKnowtreeKeyboard } from './keyboard';
  import { registerDragZone, consumeClickSuppression } from '$lib/gui/interact/dnd/pointer-drag';
  import KnowtreeToolbar from './KnowtreeToolbar.svelte';
  import KnowtreeNode from './KnowtreeNode.svelte';
  import { ctxMenuItems, openEmptySpaceMenu } from './ctx-menu';
  import type { KnowtreeCtxAction } from './ctx-menu';
  import ContextMenu, { type MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
  import WarningIcon from '$lib/gui/components/icons/WarningIcon.svelte';
  import { revealIndexLog } from '../file/reveal-log';
  import VirtualTree from '$lib/gui/components/widget/virtual-tree/VirtualTree.svelte';
  import Loader from '$lib/gui/components/element/Loader.svelte';

  const caudexRevision = caudexCtx.revision;
  const caudexReady = caudexCtx.ready;
  const caudexLoading = caudexCtx.loading;
  // relation-scoped: the tree structure (nodes/edges) only changes on a structural
  // (re)build, so the expensive tree/nodeMap derives key on THIS, not the global
  // revision — they no longer deep-copy 3k nodes on every body/attr/link edit.
  const treeRevision = caudexCtx.treeRevision;
  // a tree build waits on the settle window: the toolbar's loader shows over the current tree
  const treePending = caudexCtx.treePending;

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  // persisted per-pane state (restore at mount; save at dumps + destroy)
  // activeItemId is captured at mount: view state is keyed by the pane item this instance was created for
  // svelte-ignore state_referenced_locally
  const { saved: savedState, save: saveViewState } = usePersistedViewState(
    activeItemId,
    () => ({
      collapsed: Array.from($collapsed),
      follow,
    }),
  );
  // follow: reveal + scroll to the active file as you navigate (default on)
  let follow: boolean = $state(savedState.follow !== false);
  let initialCollapseApplied: boolean = savedState.collapsed ? true : false;

  // per-pane UI state (selection/cursor/anchor, collapse, drag, rename, create,
  // context menu): rows subscribe via the single stable `treeState` prop, so sibling-state
  // changes don't churn every mounted row. Transition semantics — e.g. lastSelected
  // (the cursor, moved by hover too) vs selectAnchor (the shift-range origin, never
  // moved by hover) — are documented + tested in knowtree-state.ts.
  // a drag or an open context menu hides the link hover (the stale preview shouldn't linger)
  const treeState = createKnowtreeState({
    initialCollapsed: savedState.collapsed || [],
    hideHover: (): void => hover.hide(),
  });
  // only the stores the parent itself reads — rows subscribe via `treeState` directly
  const {
    selected, lastSelected, selectAnchor, collapsed,
    createMode, createTarget, createValue,
    ctxMenu, nameHint, refusedHint,
    dropTarget, dropPosition,
  } = treeState;

  // scroll container ref
  let knowtreeContentEl: HTMLDivElement | undefined = $state();
  // the focusable pane wrapper — a node-click focuses it so arrow-nav stays here
  // (and doesn't get yanked into the editor when the note opens).
  let knowtreeViewEl: HTMLDivElement | undefined = $state();

  let activeFilename = $derived.by(() => {
    const itemId: string = $deferredFocusItemId;
    if (!itemId) return '';
    const doc: MkdnDoc | undefined = $documents[itemId];
    if (!doc?.filename) return '';
    return twine.stripMdExt(doc.filename);
  });

  // the file to visually highlight — tracks the active file only while following,
  // so toggling follow off freezes the highlight where it is (no scroll, no move)
  // seeds from the initial prop; the effect below tracks it while following
  // svelte-ignore state_referenced_locally
  let highlightFilename: string = $state(activeFilename);
  $effect(() => {
    if (follow) highlightFilename = activeFilename;
  });

  // cmd.tree is async: one effect per structural change awaits it and writes the view state,
  // never reading it back. a refusal keeps the last good tree under the error badge; the
  // diagnostics are the grouped list behind the warn badge, counted on it; an answer older
  // than the newest is dropped.
  let tree: kernel.CmdReturns<'tree'> | null = $state<kernel.CmdReturns<'tree'> | null>(null);
  let treeError: string | null = $state(null);
  let treeWarn: string | null = $state(null);
  let treeWarnings: number = $state(0);
  let treeReadSeq: number = 0;
  // a build running or not begun shows the full size loader; a refused or failed one reads,
  // so the view points to the file tree, which lists the duplicate filenames
  let awaiting: boolean = $derived.by((): boolean => {
    const _srev = $treeRevision;   // the build error changes with a structural (re)build
    const index: IndexStatus = { loading: $caudexLoading, ready: $caudexReady, error: synth.caudex.indexError() };
    return awaitsIndex(index);
  });
  // a cold build (the vault opening, or a config reload that changes a scan input) makes the
  // tree on screen stale: the full size loader stands in for it until the read after the build
  // settles, and a read begun before the build is dropped
  let stale: boolean = $state(false);
  let showLoader: boolean = $derived(awaiting || stale);
  $effect(() => {
    const _srev = $treeRevision;   // re-read only on structural change, not every edit
    const _ready = $caudexReady;   // and when the index opens or refuses
    if (awaiting) {
      stale = true;
      treeReadSeq++;
      return;
    }
    const seq: number = ++treeReadSeq;
    readTree(synth.cmd)
      .then((read: TreeRead): void => {
        if (seq !== treeReadSeq) return;
        if (read.tree) tree = read.tree;
        treeError = read.error;
        treeWarn = read.warn;
        treeWarnings = read.tree ? read.tree.diagnostics.length : 0;
        stale = false;
      })
      .catch((e: unknown): void => {
        treeError = e instanceof Error ? e.message : String(e);
        stale = false;
      });
  });

  let rootName = $derived(tree?.root || '');
  // the root index is "selected" as the create target — highlights the toolbar root
  // name and makes New index/entry add at root (its children = the top level).
  let rootSelected = $derived($selectAnchor === rootName && rootName !== '');
  let nodeMap = $derived.by(() => {
    const _srev = $treeRevision; // re-derive only on structural change
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived; never mutated
    const map = new Map<string, TreeNode>();
    if (tree?.nodes) {
      for (const n of tree.nodes) {
        map.set(n.name, n);
      }
    }
    return map;
  });

  // on first tree load, collapse everything except root's direct children
  $effect(() => {
    if (tree && !initialCollapseApplied) {
      initialCollapseApplied = true;
      const rootNode = nodeMap.get(tree.root);
      if (rootNode) {
        const topLevel = new Set(rootNode.children);
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- the collapsed store carries the change; auto-follow mutates its set inside an effect
        const toCollapse = new Set<string>();
        // collapse all nodes that have children and aren't the root
        for (const [name, node] of nodeMap) {
          if (name !== tree.root && node.children.length > 0 && !topLevel.has(name)) {
            toCollapse.add(name);
          }
        }
        // also collapse top-level nodes (they're visible but their children are hidden)
        for (const child of rootNode.children) {
          const childNode = nodeMap.get(child);
          if (childNode && childNode.children.length > 0) {
            toCollapse.add(child);
          }
        }
        $collapsed = toCollapse;
      }
    }
  });

  // auto-follow: expand ancestors of the active file so it's visible
  let prevActiveFilename: string = '';
  $effect(() => {
    if (follow && activeFilename && activeFilename !== prevActiveFilename && nodeMap.size > 0) {
      prevActiveFilename = activeFilename;
      const node = nodeMap.get(activeFilename);
      if (node && node.ancestors.length > 0) {
        // update() reads the set non-reactively, so this effect keys only on
        // follow/activeFilename/nodeMap (no self-retrigger on the collapse write)
        collapsed.update((cur: Set<string>): Set<string> => {
          let changed = false;
          for (const ancestor of node.ancestors) {
            if (cur.has(ancestor)) {
              cur.delete(ancestor);
              changed = true;
            }
          }
          return changed ? new Set(cur) : cur;
        });
        // reveal the active node — VirtualTree also auto-scrolls on activeKey change,
        // but call directly too so a same-key re-follow (after an ancestor expand) still
        // scrolls. The row is now in visibleRows (ancestors expanded above).
        scrollToKeyFn(activeFilename);
      }
    }
  });

  function toggleFollow(): void {
    follow = !follow;
    saveViewState(); // persist promptly (not just on destroy)
  }


  function getNodeKind(name: string): string {
    // canonical 3-way state (describeRef → nodeState): only a real ZOMBIE styles as one;
    // a query-miss (void — e.g. index not ready) falls to 'doc', never zombie.
    return synth.caudex.describeRef(name).state === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE ? 'zombie' : 'doc';
  }

  // display label per the global linkDisplay setting (title vs filename) — the SAME resolver
  // the editor crumbs / preview / live mode use, so a tree node reads consistently. Recomputes
  // on a caudex bump (title edits) or a setting toggle; the row's `name` stays the filename
  // identity (data-node-name, hover, rename) — only the visible text changes.
  const labelOf = $derived.by(() => {
    void $caudexRevision;
    return wikirefs.getHtmlTextResolver((f: string) => synth.caudex.describeRef(f).title, () => ($settings as Settings).wikilinks?.linkDisplay);
  });

  function collapseAll(): void {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- the collapsed store carries the change; auto-follow mutates its set inside an effect
    const toCollapse = new Set<string>();
    for (const [name, node] of nodeMap) {
      if (node.children.length > 0) {
        toCollapse.add(name);
      }
    }
    $collapsed = toCollapse;
  }

  function expandAll(): void {
    treeState.expandAll();
  }

  /** Get visible nodes in tree order (respects collapsed state). */
  function getVisibleNodes(nodeName: string = rootName): string[] {
    const result: string[] = [nodeName];
    if ($collapsed.has(nodeName)) return result;
    const node = nodeMap.get(nodeName);
    if (node) {
      for (const child of node.children) {
        result.push(...getVisibleNodes(child));
      }
    }
    return result;
  }

  // Flattened, windowable rows: the visible tree (respecting collapse) as one linear
  // list, each row carrying its own depth — plus a synthetic 'create' row injected at
  // the inline-create position (which used to be nested markup inside KnowtreeNode).
  // This is what VirtualTree windows: DOM cost tracks the viewport, not the node count,
  // so selection/active changes stop fanning out across every rendered node.
  type KnowtreeRow = { kind: 'node'; name: string; depth: number } | { kind: 'create'; depth: number };

  let visibleRows = $derived.by((): KnowtreeRow[] => {
    const rows: KnowtreeRow[] = [];
    const rootNode = nodeMap.get(rootName);
    if (!rootNode) return rows;
    // the inline-create anchor: explicit ctx-menu target, else the COMMITTED selection
    // (selectAnchor — the clicked/keyboard-selected node). NOT lastSelected: that's the
    // hover cursor, which drifts as the mouse moves toward the toolbar, so create would
    // target the last-hovered row instead of the one you selected. A stale target
    // (a node deleted mid-session, or an active file not in the tree) falls back to root
    // so the input always renders — otherwise "add" silently does nothing.
    const target: string | null = $createMode
      ? resolveCreateTarget($createTarget, $selectAnchor, activeFilename, (n) => nodeMap.has(n))
      : null;
    const walk = (name: string, depth: number): void => {
      rows.push({ kind: 'node', name, depth });
      // the inline-create input appears as the target's FIRST CHILD — right under it,
      // indented one level — matching where the node is actually written (addToIndexFile),
      // and staying on-screen next to the selected node (not a sibling below the subtree).
      if (target !== null && name === target) rows.push({ kind: 'create', depth: depth + 1 });
      const n = nodeMap.get(name);
      const expanded = !$collapsed.has(name);
      if (expanded && n) {
        for (const c of n.children) walk(c, depth + 1);
      }
    };
    // root-level create renders at the TOP (first child), matching where the write lands
    // (top of the root index). the root isn't a walked row, so handle it here — before
    // the children, not appended at the bottom of the whole tree.
    if ($createMode && (!target || target === rootName)) rows.push({ kind: 'create', depth: 0 });
    for (const child of rootNode.children) walk(child, 0);
    return rows;
  });

  const rowKey = (r: KnowtreeRow): string => (r.kind === 'node' ? r.name : `__create__${r.depth}`);

  // bound from VirtualTree — scroll a given node into view even when it's outside the
  // window (so it isn't in the DOM to scrollIntoView). Used by keyboard arrow-nav.
  let scrollToKeyFn: (key: string) => void = $state(() => {});

  // modeless: the row body is navigation. shift-click = range-select; cmd/ctrl adds to
  // an in-progress group (else opens as a modified click, which inverts the "always open
  // links in a new tab" setting); plain click opens the note per that setting (deferred so
  // a double-click, which renames, can cancel it).
  function handleCellClick(event: MouseEvent, name: string): void {
    event.stopPropagation();
    // clicking a node makes this pane the keyboard target: keep focus here so
    // arrow-nav works, and open the note with focusEditor:false so the editor
    // reveals it without stealing the caret.
    knowtreeViewEl?.focus();
    if (event.shiftKey) {
      selectNode(event, name);
      return;
    }
    // cmd/ctrl-click: once a REAL group is started (size > 1), toggle this cell in/out
    // of it; otherwise open as a modified click (below), which nav-file inverts under the
    // "always open links in a new tab" setting. Must be > 1, not > 0: hover sets a
    // size-1 `selected` as the cursor (see handleCellHover: "leaves a real multi-select
    // group (size > 1) intact"), so > 0 wrongly treated the hover-cursor as a group and
    // swallowed cmd+click. Group-building uses the ⠿ handle, which selects regardless.
    if ((event.metaKey || event.ctrlKey) && $selected.size > 1) {
      selectNode(event, name);
      return;
    }
    treeState.cursorTo(name);   // opening clears any handle selection, commits cursor + anchor
    if (event.metaKey || event.ctrlKey) {
      navigate.openByFilename(name, { newTab: true, focusEditor: false });
      return;
    }
    if (openTimer) clearTimeout(openTimer);
    openTimer = setTimeout(() => { openTimer = null; navigate.openByFilename(name, { newTab: false, focusEditor: false }); }, DBL_CLICK_MS);
  }

  // double-click = rename: cancel the pending open so the note never opens.
  function handleCellDblClick(event: MouseEvent, name: string): void {
    event.preventDefault();
    event.stopPropagation();
    if (openTimer) { clearTimeout(openTimer); openTimer = null; }
    treeState.startRename(name);
  }

  // the ⠿ handle is the safe edit surface: click selects (never opens); cmd/shift extend.
  function handleHandleClick(event: MouseEvent, name: string): void {
    if (consumeClickSuppression()) return;   // a drag is not a select
    event.stopPropagation();
    selectNode(event, name);
  }

  function selectNode(event: MouseEvent, name: string): void {
    // shift-range works off selectAnchor (stable — hover doesn't move it), falling
    // back to the active file so a first shift-click with nothing selected still ranges.
    treeState.select(
      name,
      getVisibleNodes(),
      { shift: event.shiftKey, meta: event.metaKey || event.ctrlKey },
      activeFilename || null,
    );
  }

  // drag and drop — the wiring lives in drag.ts (row resolution, before/inside/after,
  // performDrop). This registers the one zone over the content; the 'knowtree-node' payload
  // kind keeps tree drags out of the panes' tab logic (and multiplex drags out of the tree).
  // the drop zone is the pane's mount-time identity
  // svelte-ignore state_referenced_locally
  const zoneId: string = 'knowtree:' + activeItemId;
  const drag = createKnowtreeDrag({ zoneId, treeState, getTree: () => tree, cmd: synth.cmd, fail: getToasts().fail, indicator: getDragDropIndicator() });

  $effect(() => registerDragZone(zoneId, {
    kinds: ['knowtree-node'],
    over: drag.over,
    drop: drag.drop,
    leave: drag.leave,
  }));

  // this tree instance's multiplex pane id (recomputed when the tree changes).
  const myPaneId = $derived.by(() => {
    const _tree = $multiplex;   // subscribe so this re-derives on multiplex updates
    return resolvePaneId(multiplex, activeItemId);
  });

  function ownsKeyboard(): boolean {
    return paneOwnsKeyboard($activeNodeId, myPaneId, knowtreeViewEl);
  }

  // window-level key gate + arrow-nav apply live in keyboard.ts; the caudex-derived
  // values (visible nodes, nodeMap, root) + services come in as accessors.
  const keyboard = createKnowtreeKeyboard({
    treeState,
    getVisibleNodes: () => getVisibleNodes(),
    getNodeMap: () => nodeMap,
    getRootName: () => rootName,
    navigate,
    scrollToKey: (name) => scrollToKeyFn(name),
    isConfirmOpen: () => $confirm.open,
    ownsKeyboard,
    cancelCreate,
  });

  // cell hover moves the cursor too (treeState.hoverCursor, called by the row itself).

  function handleBackgroundClick(event: MouseEvent): void {
    // only deselect if clicking the background, not a cell
    if (event.target === event.currentTarget) {
      treeState.clearSelection();
    }
  }

  // vault commands — remove-from-tree / rename / create-link (+ index-file create) live in
  // commands.ts (the knowtree's handlers for the shared cmds.ts vocabulary). The component
  // wires them to the live tree + the vault commands; inline-input plumbing
  // (create/rename fields, focus) stays here.
  const commands = createKnowtreeCommands({
    treeState,
    getTree: () => tree,
    confirm,
    navigate,
    cmd: synth.cmd,
    createDoc: (filename: string) => fileOps.createDoc(filename),
    overwriteOccupant: createOverwrite(synth, getToasts().fail, (gone: NameConflict): void => markDeleted(gone.existingUri)),
    replaced: createFollowReplaced({ documents, multiplex, activeNodeId, activeNodeIdWithEditor }),
    isKnownNode: (n: string) => nodeMap.has(n),
    getActiveFilename: () => activeFilename,
    fail: getToasts().fail,
  });

  function handleContextMenu(event: MouseEvent, name: string): void {
    event.preventDefault();
    event.stopPropagation();
    treeState.openCtxMenu(name, event.clientX, event.clientY);
  }

  // thin dispatcher: mutations route to commands; create/rename START stays local.
  async function handleContextAction(action: KnowtreeCtxAction, name: string): Promise<void> {
    if (!tree) return;
    if (action === 'delete') await commands.removeFromTree(name);
    else if (action === 'createBranch') startCreate('branch', name);  // add under the right-clicked node
    else if (action === 'createLeaf') startCreate('leaf', name);
    else if (action === 'rename') treeState.startRename(name);
    else if (action === 'showLocation') await commands.showLocation(name);
  }

  // context-menu items — closures capture the right-clicked node; the shared
  // widget (gui/components/widget/ContextMenu) owns positioning + close.
  let ctxItems: MenuEntry[] = $derived(ctxMenuItems($ctxMenu.nodeName, rootName, (action: KnowtreeCtxAction, name: string): void => {
    void handleContextAction(action, name);
  }));

  // create new nodes — mode + explicit ctx-menu target ("add here") live in the store;
  // toolbar adds leave the target null and fall back to the active/selected node.

  // the input (shared TreeRenameInput) focuses itself on mount
  function startCreate(type: 'leaf' | 'branch', target: string | null = null): void {
    treeState.startCreate(type, target);
  }

  // click the toolbar root name → select the root index as the create target, so
  // New index/entry adds at the top level. (double-click still opens the root note.)
  function selectRoot(): void {
    treeState.clearSelection();
    selectAnchor.set(rootName);
    lastSelected.set(rootName);
  }

  function cancelCreate(): void {
    treeState.cancelCreate();
  }

  // inline rename (mirrors the file tree): dblclick or Enter → rename; commit ripples
  // the [[wikilink]]s (incl. the knowtree index outline) via cmd.rename.
  // Enter / Escape / click-away are TreeRenameInput's (shared with the file tree); a
  // taken name settles through the shared dialog in commands.
  let openTimer: ReturnType<typeof setTimeout> | null = null;

  async function confirmRename(): Promise<void> {
    await commands.commitRename();
  }

  async function confirmCreate(): Promise<void> {
    await commands.commitCreate();
  }

  // the index refusal's "Show in file tree": the file tree comes forward with its index log open
  function showFileTree(): void {
    revealIndexLog(multiplex, indexLogReveal, sidebars);
  }

  // a reveal request with no tree lands on the error body, which is already in view
  $effect(() => {
    if ($knowtreeLogReveal && !tree && treeError !== null) knowtreeLogReveal.take();
  });
</script>

<ContextMenu
  open={$ctxMenu.visible}
  x={$ctxMenu.x}
  y={$ctxMenu.y}
  items={ctxItems}
  onclose={() => treeState.closeCtxMenu()}
/>


<!-- arrow-nav is handled here (window-level) but gated to the owning pane via
     ownsKeyboard(), not the wrapper's DOM focus — see handleWindowKeydown. -->
<svelte:window onkeydown={keyboard.handleWindowKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="knowtree-view" tabindex="0" bind:this={knowtreeViewEl}
  oncontextmenu={(e) => openEmptySpaceMenu(e, treeState, rootName)}
  data-drag-zone={'knowtree:' + activeItemId}
  onclick={handleBackgroundClick}
>
  {#if tree && !showLoader}
    <KnowtreeToolbar
      {rootName}
      {rootSelected}
      rootDropInside={$dropTarget === rootName && $dropPosition === 'inside'}
      {follow}
      ontogglefollow={toggleFollow}
      onexpandall={expandAll}
      oncollapseall={collapseAll}
      oncreatebranch={() => startCreate('branch')}
      oncreateleaf={() => startCreate('leaf')}
      onselectroot={selectRoot}
      onopenroot={() => navigate.openByFilename(rootName, { newTab: false, focusEditor: false })}
      loader={$treePending}
      error={treeError}
      warn={treeWarn}
      warnings={treeWarnings}
      logReveal={knowtreeLogReveal}
    />
  {/if}
  <div class="knowtree-content" onclick={handleBackgroundClick}>
    {#if showLoader}
      <Loader />
    {:else if !tree && treeError !== null}
      <!-- no tree, no root row, no badge: the build error is the view; the index refusal points at the file tree -->
      <div class="build-error" data-testid="knowtree-error">
        <WarningIcon size={22} />
        <p class="build-error-text">{treeError}</p>
        {#if treeError === INDEX_REFUSED}
          <button type="button" class="build-error-btn" data-testid="knowtree-show-file-tree" onclick={showFileTree}>Show in file tree</button>
        {/if}
      </div>
    {:else if !tree}
      <p class="placeholder">No knowledge tree</p>
    {:else if tree}
      <VirtualTree
        items={visibleRows}
        getKey={rowKey}
        activeKey={follow ? highlightFilename : null}
        estimateSize={26}
        bind:scrollToKey={scrollToKeyFn}
        bind:scrollEl={knowtreeContentEl}
      >
        {#snippet row(r, _i)}
          {#if r.kind === 'node'}
            <KnowtreeNode
              name={r.name}
              depth={r.depth}
              rev={$caudexRevision}
              {nodeMap} {treeState}
              activeFilename={highlightFilename}
              {getNodeKind}
              {labelOf}
              oncellclick={handleCellClick}
              onhandleclick={handleHandleClick}
              ondblclick={handleCellDblClick}
              onhandlepress={drag.armNodePress}
              oncontextmenu={handleContextMenu}
              onrenamecommit={confirmRename}
              onrenamecancel={treeState.cancelRename}
            />
          {:else}
            <div class="create-input-row" style="padding-left: {r.depth * 14 + 8}px">
              <span class="tree-dot" class:dot-branch={$createMode === 'branch'} class:dot-leaf={$createMode === 'leaf'}></span>
              <TreeRenameInput
                bind:value={$createValue}
                placeholder={$createMode === 'branch' ? 'Index name...' : 'Entry name...'}
                hint={$nameHint}
                onplaced={treeState.noteInputRect}
                oncommit={confirmCreate}
                oncancel={cancelCreate}
              />
            </div>
          {/if}
        {/snippet}
      </VirtualTree>
    {/if}
  </div>
</div>

{#if $refusedHint}
  <TreeNameHint text={$refusedHint.text} rect={$refusedHint.rect} />
{/if}


<style>
  .knowtree-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    -webkit-user-select: none;
    user-select: none;
  }

  .knowtree-view * {
    -webkit-user-select: none;
    user-select: none;
  }

  .knowtree-content {
    flex: 1;
    min-height: 0;        /* let the flex child shrink so VirtualTree can scroll internally */
    overflow: hidden;     /* VirtualTree (.vtree) owns the scroll now */
    /* horizontal padding lives on the rows (.tree-cell) so their washes bleed to the pane edge */
    padding: 4px 0;
  }

  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    font-style: italic;
    padding: 8px 20px;    /* +8px absorbs the container padding that moved into the rows */
  }

  /* the build error with no tree: the message takes the empty view, the sigil in the error tint */
  .build-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 24px 20px;
    color: var(--wb-syntax-error);
    text-align: center;
  }

  .build-error-text {
    margin: 0;
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .build-error-btn {
    padding: 4px 12px;
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 6px;
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
    font: inherit;
    font-size: 0.8em;
    cursor: pointer;
  }

  .build-error-btn:hover {
    background-color: var(--wb-hover-bg);
    color: var(--wb-hover-color);
  }

  /* root-level create input (when nothing is selected) */
  /* the input is the shared themed TreeRenameInput (own style scope, carries its own
     left margin); the row sets the knowtree's name size for it to inherit */
  .create-input-row {
    display: flex;
    align-items: center;
    font-size: 0.85em;
    padding: 4px 8px;
    padding-right: 16px;  /* +8px absorbs the container padding that moved into the rows */
  }

  .tree-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .tree-dot.dot-branch { background-color: var(--wb-node-index); box-shadow: 0 0 0 2px var(--wb-node-index-band); }
  .tree-dot.dot-leaf { background-color: var(--wb-node-doc); box-shadow: 0 0 0 2px var(--wb-node-doc-band); }
</style>
