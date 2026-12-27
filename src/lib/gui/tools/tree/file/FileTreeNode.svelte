<script lang='ts'>
  import type { FileSystemNode, FileTreeAction } from './types';
  import type { FileTreeState } from './state';
  import { getHover } from '$lib/gui/context';
  import { useHost } from '$lib/gui/tools/tool-view-state.svelte';
  import { consumeClickSuppression } from '$lib/gui/interact/dnd/pointer-drag';
  import { DBL_CLICK_MS } from '$lib/gui/interact/wikilinks';
  import TreeRenameInput from '$lib/gui/tools/tree/TreeRenameInput.svelte';
  import TreeGuides from '$lib/gui/tools/tree/TreeGuides.svelte';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  // colored file-type brand icons (Material Icon Theme, MIT) — see components/icons/filetype/
  import Markdown from '$lib/gui/components/icons/filetype/markdown.svelte';
  import Json from '$lib/gui/components/icons/filetype/json.svelte';
  import Yaml from '$lib/gui/components/icons/filetype/yaml.svelte';
  import Toml from '$lib/gui/components/icons/filetype/toml.svelte';
  import Css from '$lib/gui/components/icons/filetype/css.svelte';
  import DocFile from '$lib/gui/components/icons/filetype/document.svelte';
  import Table from '$lib/gui/components/icons/filetype/table.svelte';
  import ImgFile from '$lib/gui/components/icons/filetype/image.svelte';
  import AudioFile from '$lib/gui/components/icons/filetype/audio.svelte';
  import VideoFile from '$lib/gui/components/icons/filetype/video.svelte';
  import Pdf from '$lib/gui/components/icons/filetype/pdf.svelte';
  import Typescript from '$lib/gui/components/icons/filetype/typescript.svelte';
  import Javascript from '$lib/gui/components/icons/filetype/javascript.svelte';
  import Python from '$lib/gui/components/icons/filetype/python.svelte';
  import Rust from '$lib/gui/components/icons/filetype/rust.svelte';
  import Html from '$lib/gui/components/icons/filetype/html.svelte';
  import SvelteFile from '$lib/gui/components/icons/filetype/svelte.svelte';
  import Console from '$lib/gui/components/icons/filetype/console.svelte';
  import GenericFile from '$lib/gui/components/icons/filetype/file.svelte';
  import { fileIconType, type FileIconType } from './icon';

  const FILE_ICONS: Record<FileIconType, typeof GenericFile> = {
    markdown: Markdown, json: Json, yaml: Yaml, toml: Toml, css: Css,
    document: DocFile, table: Table, image: ImgFile, audio: AudioFile,
    video: VideoFile, pdf: Pdf, typescript: Typescript, javascript: Javascript,
    python: Python, rust: Rust, html: Html, svelte: SvelteFile, console: Console,
    file: GenericFile,
  };

  interface Props {
    fileNode: FileSystemNode;
    level?: number;
    /** the currently OPEN file — its own (primary) highlight, distinct from the
     *  hover/keyboard (secondary) inspect cursor. */
    activeFilePath?: string;
    /** outside the `[vault]` scope: listed from disk, absent from the index */
    excluded?: boolean;
    hidden?: boolean;
    /** shares its filename with another file: the index refuses until one is renamed or deleted */
    duplicate?: boolean;
    // the pane's UI state (focus cursor/selection/menu/drag-over): a single STABLE
    // prop — rows subscribe to the stores inside, so sibling-state changes don't
    // churn every mounted row's props. Data still arrives as plain props.
    treeState: FileTreeState;
    onselect?: (path: string, event: { shift: boolean; meta: boolean }) => void;
    ontoggle?: () => void;
    onaction?: (detail: FileTreeAction | Record<string, string>) => void;
    onhandlepress: (e: PointerEvent, path: string) => void;
  }

  let { fileNode, level = 0, activeFilePath = '', excluded = false, hidden = false, duplicate = false, treeState, onselect, ontoggle, onaction, onhandlepress }: Props = $props();

  // shared link-hover preview (per-view gated; FileTree defaults OFF —
  // opt-in via Settings). Only md rows resolve to nodes worth previewing.
  const hover = getHover();
  // the host's tool id picks its per-view hover toggle
  const hoverView: string | undefined = useHost()?.tool.id;

  // treeState is a stable store bundle; its stores are pulled out once at mount
  // svelte-ignore state_referenced_locally
  const { focusNode, renameValue, selected, dragOverPath, nameHint } = treeState;

  let isFocused = $derived($focusNode && fileNode.path === $focusNode.path);
  let isActiveFile = $derived(!!activeFilePath && fileNode.path === activeFilePath);
  let isSelected = $derived($selected.has(fileNode.path));
  let isBeingMoved = $derived($focusNode.isMovingNode && fileNode.path === $focusNode.path);
  let isDragOver = $derived($dragOverPath !== null && $dragOverPath === fileNode.path && fileNode.type === 'folder');
  // ide-style: a file's icon is chosen from its extension (folders use the caret)
  let iconType = $derived(fileNode.type === 'file' ? fileIconType(fileNode.path) : 'file');
  let rowEl: HTMLElement | undefined = $state();   // drag image = the whole row, though drag starts on the handle
  let openTimer: ReturnType<typeof setTimeout> | null = null;   // deferred single-click open, cancelled by a double-click (rename)

  function emit(detail: FileTreeAction | Record<string, string>): void {
    onaction?.(detail);
  }

  // file ops

  function toggleExpand(): void {
    // the owner (FileTree) flips `expanded` on its $state tree via ontoggle; the
    // row never mutates its own prop (svelte ownership).
    if (fileNode.type === 'folder') {
      ontoggle?.();
    }
  }

  // modeless: the row body is always navigation — click opens a file / toggles a folder.
  // Modifier-clicks select instead, and never toggle a folder's expansion.
  function handleNodeClick(event: MouseEvent): void {
    event.stopPropagation();
    if ($focusNode.isMovingNode) return;

    treeState.cursorTo({ path: fileNode.path, name: fileNode.name, type: fileNode.type });

    // shift → range-select (files + folders); cmd/ctrl on a folder → toggle its selection
    // (a folder has no "open in new tab", so cmd is free to select there). Neither expands.
    if (event.shiftKey) {
      onselect?.(fileNode.path, { shift: true, meta: false });
      return;
    }
    if ((event.metaKey || event.ctrlKey) && fileNode.type === 'folder') {
      onselect?.(fileNode.path, { shift: false, meta: true });
      return;
    }
    // cmd/ctrl on a FILE while a group is started → toggle it into the group
    // (instead of opening a new tab).
    if ((event.metaKey || event.ctrlKey) && $selected.size > 0) {
      onselect?.(fileNode.path, { shift: false, meta: true });
      return;
    }

    // plain click: folders toggle immediately. cmd/ctrl on a FILE → new tab immediately.
    if (fileNode.type === 'folder') {
      toggleExpand();
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      emit({ type: 'openFile', path: fileNode.path, name: fileNode.name, newTab: true });
      return;
    }
    // plain file click: DEFER the open so a double-click (which renames) can cancel it —
    // otherwise the file opens on the first click before we know a rename was intended.
    if (openTimer) clearTimeout(openTimer);
    openTimer = setTimeout(() => {
      openTimer = null;
      emit({ type: 'openFile', path: fileNode.path, name: fileNode.name, newTab: false });
    }, DBL_CLICK_MS);
  }

  // double-click = rename: cancel the pending single-click open so the file never opens.
  function handleNodeDblClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (openTimer) { clearTimeout(openTimer); openTimer = null; }
    emit({ type: 'startRenameNode' });
  }

  // the ⠿ handle is the safe edit surface: click selects (never opens); cmd/shift extend.
  function handleHandleClick(event: MouseEvent): void {
    if (consumeClickSuppression()) return;   // a drag is not a select
    event.stopPropagation();
    if ($focusNode.isMovingNode) return;
    treeState.cursorTo({ path: fileNode.path, name: fileNode.name, type: fileNode.type });
    onselect?.(fileNode.path, { shift: event.shiftKey, meta: event.metaKey || event.ctrlKey });
  }

  // context menu

  function openContextMenu(event: MouseEvent): void {
    treeState.cursorTo({ path: fileNode.path, name: fileNode.name, type: fileNode.type });
    treeState.openContextMenu(
      { path: fileNode.path, name: fileNode.name, type: fileNode.type },
      event.clientX,
      event.clientY,
    );
  }

  // drag and drop







  // the inline input: Enter commits, Escape or clicking away cancels (TreeRenameInput owns
  // the keys and the one-shot settle; this owns what commit/cancel mean for the row).

  function commitInput(): void {
    if ($focusNode.isCreatingNewNode) {
      if ($focusNode.type === 'file') {
        emit({ type: 'createNewFile', path: fileNode.path, name: fileNode.name });
      } else {
        emit({ type: 'createNewFolder', path: fileNode.path, name: fileNode.name });
      }
      resetFocusNode();
    } else if ($focusNode.isRenamingNode) {
      // FileTree.renameNode owns the focus from here; resetting it would blank the cursor
      // and drop the highlight
      emit({ type: 'renameNode', path: fileNode.path, newName: $renameValue });
    }
  }

  function cancelInput(): void {
    if ($focusNode.isCreatingNewNode) {
      if ($focusNode.type === 'file') {
        emit({ type: 'cancelCreateNewFile', path: fileNode.path });
      } else {
        emit({ type: 'cancelCreateNewFolder', path: fileNode.path });
      }
      resetFocusNode();
    } else if ($focusNode.isRenamingNode) {
      // FileTree.cancelRenameNode owns the final focus (keeps the cell selected).
      emit({ type: 'cancelRenameNode' });
    }
  }

  function resetFocusNode(): void {
    treeState.resetFocus();
  }

  // hovering a row makes it the active cursor cell — shared with the arrow keys, so
  // a subsequent arrow continues from where the mouse last was. leaves the open file
  // (.active) and any multi-select group untouched; just moves the cursor (focusNode).
  // the in-progress create/rename/move guards live in treeState.hoverCursor.
  function handleMouseEnter(e: MouseEvent): void {
    treeState.hoverCursor({ path: fileNode.path, name: fileNode.name, type: fileNode.type });
    if (fileNode.type === 'file' && fileNode.name.endsWith('.md')) {
      hover.show(fileNode.name.slice(0, -3), e.clientX, e.clientY, hoverView);
    }
  }

  function handleMouseLeave(): void {
    hover.hide();
  }

</script>

<!-- a new row's input names the row itself (it is not on disk yet); a rename input edits the
     tree state's draft, so the row keeps its disk name until the rename lands -->
{#snippet nameCell()}
  {#if $focusNode.isCreatingNewNode && fileNode.id === $focusNode.id}
    <TreeRenameInput
      hint={$nameHint}
      onplaced={treeState.noteInputRect}
      bind:value={fileNode.name}
      selectAll={fileNode.type === 'folder'}
      selectStem={fileNode.type === 'file'}
      oncommit={commitInput}
      oncancel={cancelInput}
    />
  {:else if $focusNode.isRenamingNode && fileNode.path === $focusNode.path}
    <TreeRenameInput
      hint={$nameHint}
      onplaced={treeState.noteInputRect}
      bind:value={$renameValue}
      selectAll={fileNode.type === 'folder'}
      selectStem={fileNode.type === 'file'}
      oncommit={commitInput}
      oncancel={cancelInput}
    />
  {:else}
    <span class="name">{fileNode.name}</span>
  {/if}
{/snippet}

<div class="node-container">
  <!-- per-row ancestor guide-lines (shared TreeGuides): file geometry = offset 29, step 16
       (10px row inset + 4px .label pad + 15px to the right-aligned caret glyph center;
       knowtree is 25 — same component, 4px less because its caret has no .label wrapper) -->
  <TreeGuides depth={level} offset={29} step={16} />
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="node"
       bind:this={rowEl}
       class:active={isActiveFile}
       class:focused={isFocused}
       class:selected={isSelected}
       class:being-dragged={isBeingMoved}
       class:drag-over={isDragOver}
       class:hidden={hidden}
       class:excluded
       class:duplicate
       data-fe-path={fileNode.path}
       data-fe-type={fileNode.type}
       onmouseenter={handleMouseEnter}
       onmouseleave={handleMouseLeave}
       onclick={handleNodeClick}
       ondblclick={handleNodeDblClick}
       oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); openContextMenu(e); }}>
    <!-- +10px = the horizontal padding absorbed from .file-tree-container (full-bleed washes) -->
    <div class="node-content" style={`padding-left: ${level * 16 + 10}px;`}>
      {#if fileNode.type === 'folder'}
        <span class="label">
          <!-- shared Caret; no onclick — the click bubbles to the row, which toggles folders -->
          <Caret open={fileNode.expanded} label={fileNode.expanded ? 'Collapse' : 'Expand'} />
          {@render nameCell()}
        </span>
      {:else}
        {@const FileTypeIcon = FILE_ICONS[iconType]}
        <span class="label">
          <span class="tree-icon">
            <FileTypeIcon />
          </span>
          {@render nameCell()}
        </span>
      {/if}
      <!-- persistent edit handle: click = select (safe, never opens), drag = move.
           mouse-only by design — keyboard users navigate/open via arrows + Enter, rename via Shift+Enter/F2. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span
        class="drag-handle"
        title="Drag to move · click to select"
        onpointerdown={(e) => onhandlepress(e, fileNode.path)}
        onclick={handleHandleClick}
        ondblclick={(e) => e.stopPropagation()}
      >⠿</span>
    </div>
  </div>
</div>

<style>
  .node-container {
    width: 100%;
    position: relative;   /* anchor the per-row guide-lines (shared TreeGuides) */
  }

  .node {
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    width: 100%;
    box-sizing: border-box;
    position: relative;
  }


  /* edge-to-edge: the hover/selected wash fills the WHOLE row (no rounded-pill inset) */
  .node::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    border-radius: 0;
    background-color: transparent;
    transition: background-color 0.1s ease;
    pointer-events: none;
  }

  /* NB: no .node:hover cell-highlight -- hoverCursor moves the cursor (.focused) onto
     the hovered row, so .focused IS the hover look. A separate :hover rule would
     paint a SECOND cell when the keyboard cursor moves away while the mouse stays put
     (the "two highlighted cells" bug). (:hover still reveals the drag-handle below.) */

  .node-content {
    /* always flex so the persistent drag-handle (margin-left:auto) sits at the row's end */
    display: flex;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    position: relative;
    z-index: 1;
    padding-right: 4px;   /* drag handle hugs the right edge */
  }

  /* .active is the currently OPEN file — the hover wash (--wb-hover-bg), same as the
     cursor, so the open file KEEPS its highlight as the hover/keyboard cursor moves off
     it (RULED 2026-09-10: uniform with Knowtree's .tree-cell.active). The wash reads
     consistently on every theme (the theme background-accent sat near-invisible on the
     dark panes). */
  .node.active::before {
    background-color: var(--wb-hover-bg);
  }

  /* .focused is the keyboard/hover cursor (arrow keys move it) — the SECONDARY
     "inspecting this node" highlight, identical to a mouse hover regardless of
     method, matching Knowtree's .selected. (Handle multi-select keeps the outline.) */
  .node.focused {
    color: var(--wb-syntax-wiki);
  }

  .node.focused::before {
    background-color: var(--wb-hover-bg);
  }

  .node.selected::before {
    background-color: var(--wb-accent-color-light);
  }

  .node.selected {
    outline: 1px solid var(--wb-accent-color-dark);
  }

  /* base .drag-handle lives in app.css (gui/styles); hidden at rest, revealed
     only when its row is hovered. */
  .drag-handle {
    opacity: 0;
  }

  .node:hover .drag-handle {
    opacity: 1;
  }

  .node.being-dragged {
    opacity: 0.5;
  }

  .node.excluded,
  .node.hidden {
    opacity: 0.5;
  }

  /* a duplicate filename: the index log lists it, the row carries the same error tint */
  .node.duplicate::after {
    content: '';
    position: absolute;
    inset: 1px;
    border: 1px solid var(--wb-syntax-error);
    border-radius: 3px;
    pointer-events: none;
  }

  .node.drag-over::before {
    background-color: var(--wb-hover-color);
    opacity: 0.5;
  }

  .node.drag-over {
    outline: 2px solid var(--wb-hover-color);
  }

  .tree-icon {
    height: 16px;
    /* 20px leading slot matches the folder Caret (and Knowtree geometry) so file names
       line up with folder names */
    width: 20px;
    flex-shrink: 0;
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    /* right-align (like the folder caret): lands the icon midway between its guide line
       (slot's left edge) and the name (slot-right + 0.5em), and aligns it vertically with
       the folder carets */
    justify-content: flex-end;
  }
  .label {
    display: flex;
    align-items: center;
    flex: 1 1 auto;
    min-width: 0;   /* allow the name to ellipsis instead of shoving the handle out */
    padding: 2px 4px;
    border-radius: 0.25rem;
    white-space: nowrap;
    overflow: hidden;
    position: relative;
    z-index: 1;
  }

  .name {
    margin-left: 0.5em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex-grow: 1;
  }

  /* the create/rename input is the shared themed TreeRenameInput (own style scope) */
</style>
