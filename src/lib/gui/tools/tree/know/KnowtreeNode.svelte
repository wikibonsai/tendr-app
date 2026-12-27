<script lang='ts'>
  import type { TreeNode } from './read';

import Caret from '$lib/gui/components/element/Caret.svelte';
import NodeLink from '$lib/gui/components/element/NodeLink.svelte';
import Node from '$lib/gui/components/element/Node.svelte';
import TreeRenameInput from '$lib/gui/tools/tree/TreeRenameInput.svelte';
import { renameNote } from '$lib/gui/tools/tree/taken-name';
import TreeGuides from '$lib/gui/tools/tree/TreeGuides.svelte';
import type { Readable } from 'svelte/store';
import { getHover, getVaultConfig, getSynth, getIsDark } from '$lib/gui/context';
import { useHost } from '$lib/gui/tools/tool-view-state.svelte';
import { doctypeHoverStyle } from '$lib/gui/interact/hover-highlight';
import type { KnowtreeState } from './state';

  const hover = getHover();
  // the host's tool id picks its per-view hover toggle
  const hoverView: string | undefined = useHost()?.tool.id;
  const config = getVaultConfig();
  const synth = getSynth();
  const isDark: Readable<boolean> = getIsDark();

  // A SINGLE flat row (no recursion): the parent Knowtree flattens the visible tree into
  // a windowed list and renders one of these per row. Depth drives the indent + the
  // per-row vertical guide-lines (which stack across rows to read as continuous lines,
  // replacing the old per-subtree `.tree-guide-lines` wrapper that nesting provided).
  interface Props {
    name: string;
    depth: number;
    // global caudex revision — the tree structure (nodeMap) is now keyed on the narrower
    // treeRevision, so this is threaded in ONLY to keep the per-node zombie/doc `kind` fresh
    // (e.g. click-to-create fills a zombie) without rebuilding the whole 3k-node tree. Cheap:
    // only the ~viewport rows are mounted (virtualized).
    rev: number;
    nodeMap: Map<string, TreeNode>;
    activeFilename: string;
    getNodeKind: (name: string) => string;
    // display label per the linkDisplay setting (title vs filename) — the row's `name` stays
    // its filename identity (data-node-name, hover, rename); only the visible text uses this.
    labelOf: (name: string) => string;
    // the pane's UI state (selection/drag/rename/...): a single STABLE prop — rows
    // subscribe to the stores inside, so sibling-state changes don't churn every
    // mounted row's props. Data still arrives as plain props above.
    treeState: KnowtreeState;
    oncellclick: (e: MouseEvent, name: string) => void;
    onhandleclick: (e: MouseEvent, name: string) => void;
    ondblclick: (e: MouseEvent, name: string) => void;
    onhandlepress: (e: PointerEvent, name: string) => void;
    oncontextmenu: (e: MouseEvent, name: string) => void;
    onrenamecommit: () => void;
    onrenamecancel: () => void;
  }

  let {
    name, depth, rev, nodeMap, activeFilename, getNodeKind, labelOf, treeState,
    oncellclick, onhandleclick, ondblclick, onhandlepress,
    oncontextmenu, onrenamecommit, onrenamecancel,
  }: Props = $props();

  // treeState is a stable store bundle; its stores are pulled out once at mount
  // svelte-ignore state_referenced_locally
  const { selected, collapsed, draggedNode, dropTarget, dropPosition, renameTarget, renameValue, hoverSuppressed, nameHint } = treeState;

  let isRenaming = $derived(name === $renameTarget);

  // drag starts on the ⠿ handle, but the drag preview should be the whole row
  let cellEl: HTMLElement | undefined = $state();
  let node = $derived(nodeMap.get(name));
  let hasChildren = $derived(node && node.children.length > 0);
  let isActive = $derived(name === activeFilename);
  let isCollapsed = $derived($collapsed.has(name));
  // docstate (zombie) — the state INPUT to the dot's Motif (branch-ness is doctype-level now,
  // resolved inside Node from the doctype, so no structural flag is threaded). depend on `rev`
  // so a zombie→doc transition (a caudex change without a tree structure change) still
  // refreshes the dot, even though the tree derive no longer does.
  let isZombie = $derived.by(() => { void rev; return getNodeKind(name) === 'zombie'; });
  // hover text tints to this node's doctype color (sets --hover-doctype; see hover-highlight.ts)
  let hoverStyle: string = $derived.by(() => {
    void rev; void $config;
    return doctypeHoverStyle(synth.config, name, isZombie, $isDark);
  });
  let isDragged = $derived($draggedNode === name);
  let isSelected = $derived($selected.has(name));
  let isDropTarget = $derived($dropTarget === name);

  // the rename input (shared TreeRenameInput) mounts exactly when this row enters rename
  // mode — it owns its own focus+select, theming, and the Enter / Escape / click-away keys.
</script>

<div class="tree-node">
  <!-- per-row ancestor guide-lines (shared TreeGuides): sem geometry = offset 25, step 14
       (offset = 10px row inset + 15px to the right-aligned caret glyph's center) -->
  <TreeGuides {depth} offset={25} step={14} />
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    bind:this={cellEl}
    data-node-name={name}
    class="tree-cell"
    style={hoverStyle}
    class:active={isActive}
    class:selected={isSelected}
    class:dragging={isDragged}
    class:drop-before={isDropTarget && $dropPosition === 'before'}
    class:drop-inside={isDropTarget && $dropPosition === 'inside'}
    class:drop-after={isDropTarget && $dropPosition === 'after'}
    onmouseenter={() => treeState.hoverCursor(name)}
    onclick={(e) => oncellclick(e, name)}
    ondblclick={(e) => ondblclick(e, name)}
    oncontextmenu={(e) => oncontextmenu(e, name)}
  >
    <span class="tree-indent" style="width: {depth * 14}px"></span>
    {#if hasChildren}
      <Caret open={!isCollapsed} label={isCollapsed ? 'Expand' : 'Collapse'} onclick={(e) => { e.stopPropagation(); treeState.toggleCollapse(name); }} />
    {:else}
      <span class="tree-leaf-dash">–</span>
    {/if}
    <!-- the dot is the "show in graph" affordance (always on); the name click opens the
         file, and the ⠿ handle drives drag/selection. -->
    <NodeLink filename={name}>
      <Node filename={name} {isZombie} {rev} />
    </NodeLink>
    {#if isRenaming}
      <TreeRenameInput
        bind:value={$renameValue}
        selectAll
        hint={$nameHint}
        note={isZombie ? null : renameNote(labelOf(name), name, $renameValue, synth.config.titleCase())}
        suffix={isZombie ? undefined : '.md'}
        onplaced={treeState.noteInputRect}
        oncommit={onrenamecommit}
        oncancel={onrenamecancel}
      />
    {:else}
      <span
        class="tree-name"
        class:zombie={isZombie}
        onmouseenter={(e) => { if (!$hoverSuppressed) hover.show(name, e.clientX, e.clientY, hoverView); }}
        onmouseleave={() => hover.hide()}
      >
        {labelOf(name)}
      </span>
    {/if}
    <!-- persistent edit handle: click = select (safe, never opens), drag = reparent.
         mouse-only by design — keyboard selects/opens via arrows + Enter. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span
      class="drag-handle"
      title="Drag to move · click to select"
      onpointerdown={(e) => onhandlepress(e, name)}
      onclick={(e) => onhandleclick(e, name)}
      ondblclick={(e) => e.stopPropagation()}
    >⠿</span>
  </div>
</div>

<style>
  .tree-node {
    margin: 0;
    position: relative;   /* anchor the per-row guide-lines (shared TreeGuides) */
  }

  .tree-cell {
    display: flex;
    align-items: center;
    /* dense, file-tree-like rows: 2px vertical; 10px left inset, 4px right so the
       drag handle hugs the edge. The wash still bleeds — .knowtree-content dropped its
       horizontal padding, so the cell is full-width and this padding is internal. */
    padding: 2px 4px 2px 10px;
    /* NO container gap: a 0-width indent spacer would add a phantom 6px before the
       caret (and desync the guide lines). Spacing is the dot's explicit margins below. */
    /* edge-to-edge: the hover/selected wash fills the WHOLE row (no rounded-pill inset
       or inter-row margin gap) */
    background-color: transparent;
    border: 1px solid transparent;
    transition: background-color 0.1s;
  }
  /* even caret → dot → name spacing: the dot carries 6px on each side (no container
     gap, so the indent spacer stays flush and the guide lines line up with the caret) */
  .tree-cell :global(.node-dot) { margin: 0 6px; }

  /* modeless: the row body is always navigation (click opens) */
  .tree-cell { cursor: pointer; }
  /* NB: no `.tree-cell:hover` cell-highlight — hoverCursor moves the cursor
     (.selected) onto the hovered row, so .selected IS the hover look. A separate
     :hover rule would paint a SECOND cell when the keyboard cursor moves away
     while the mouse stays put (the "two highlighted cells" bug — same fix as
     FileTree). (:hover still reveals the drag-handle below.) */
  /* the open file carries the hover wash (uniform with FileTree's .node.active),
     consistent on every theme — the background-accent sat near-invisible on the dark panes */
  .tree-cell.active { background-color: var(--wb-hover-bg); }
  /* selected (mouse hover via hoverCursor, keyboard cursor, or ⠿-handle pick)
     reads as "inspecting this node" — regardless of how you got here. outline
     stays a distinct signal for .active (the open file). */
  .tree-cell.selected { background-color: var(--wb-hover-bg); color: var(--wb-syntax-wiki); }

  .tree-cell.dragging { opacity: 0.5; }

  /* base .drag-handle lives in gui/styles/app.css; hidden at rest, revealed only
     when its row is hovered — matching FileTree (reveal on real :hover, not on the
     keyboard/.selected cursor, so a keyboard-moved cursor doesn't show the handle). */
  .drag-handle { opacity: 0; }
  .tree-cell:hover .drag-handle { opacity: 1; }

  .tree-cell.drop-before { position: relative; }
  .tree-cell.drop-before::before { content: ''; position: absolute; top: -2px; left: 4px; right: 4px; height: 2px; background-color: var(--wb-hover-color); border-radius: 1px; pointer-events: none; }

  .tree-cell.drop-inside { border-color: var(--wb-hover-color); }

  .tree-cell.drop-after { position: relative; }
  .tree-cell.drop-after::after { content: ''; position: absolute; bottom: -2px; left: 4px; right: 4px; height: 2px; background-color: var(--wb-hover-color); border-radius: 1px; pointer-events: none; }

  .tree-indent { flex-shrink: 0; }

  /* the expand/collapse caret is the shared Caret element (glyph → accent on hover,
     no competing background); the leaf placeholder matches its 20px slot for alignment */
  .tree-leaf-dash { display: inline-flex; align-items: center; justify-content: flex-end; width: 20px; height: 20px; flex-shrink: 0; color: var(--wb-accent-text-color); opacity: 0.3; font-size: 0.7em; }

  .tree-name { font-size: 0.85em; color: var(--wb-view-link); padding: 1px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .tree-name.zombie { color: var(--wb-view-zombie); }
  /* "inspecting" tints the name to its doctype color — .tree-name sets its own
     color, so the cell's color must be re-applied to the name. selection follows
     hover (hoverCursor), so .selected alone carries the look; a :hover half here
     would leave a stale hover tint on the row when the keyboard cursor moves away
     (the "two highlighted cells" bug). `--hover-doctype` is set on the cell;
     zombies fall back to the link color. */
  .tree-cell.selected .tree-name { color: var(--hover-doctype, var(--wb-syntax-wiki)); }
  /* a zombie has no doctype color — on hover/select its name takes the accent */
  .tree-cell.selected .tree-name.zombie { color: var(--wb-accent); }

  /* the node status-dot (color + band) now lives in the shared Node.svelte component. */

  /* drag handle styles are in app.css */
</style>
