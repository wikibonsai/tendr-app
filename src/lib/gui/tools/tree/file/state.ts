/**
 * per-instance FileTree UI state.
 *
 * One factory instance per tree pane holds the focus cursor, the context menu and
 * the multi-select group: rows subscribe via a single stable `treeState` prop, and
 * panes never bleed cursor/menu state into each other
 */

import { get, writable, type Writable } from 'svelte/store';
import type { FileTreeFocusNode, ContextMenuState } from './types';
import { createTreeSelection } from '../tree-state';
import { createNameHints, type NameHints } from '../taken-name';

/** a row's identity, as the state needs it (a slice of FileSystemNode) */
export interface FileTreeNodeRef {
  path: string;
  name: string;
  type: 'file' | 'folder';
}

export function initialFocusNode(overrides: Partial<FileTreeFocusNode> = {}): FileTreeFocusNode {
  return {
    type: 'folder',
    path: '',
    name: '',
    isCreatingNewNode: false,
    isRenamingNode: false,
    isMovingNode: false,
    isDeletingNode: false,
    ...overrides,
  };
}

/** the name-hint pills ride along from the shared tree state (taken-name.ts) */
export interface FileTreeState extends NameHints {
  /** the keyboard/hover cursor + create/rename/move/delete mode flags */
  focusNode: Writable<FileTreeFocusNode>;
  /** the name typed in the open rename input; the row keeps its disk name until the rename lands */
  renameValue: Writable<string>;
  contextMenu: Writable<ContextMenuState>;
  /** the multi-select group (⠿ handle / shift / meta) */
  selected: Writable<Set<string>>;
  /** the shift-range anchor within the selection */
  selectAnchor: Writable<string | null>;
  /** the folder currently hovered by an in-progress drag */
  dragOverPath: Writable<string | null>;

  /** move the cursor to a row, preserving mode flags (click/handle-click path) */
  cursorTo(node: FileTreeNodeRef): void;
  /**
   * hover moves the cursor too (shared with the arrow keys) — but never while a
   * create/rename/move is in progress, and not for the already-focused row
   */
  hoverCursor(node: FileTreeNodeRef): void;
  /**
   * keyboard arrow move: plain move drops the group + commits a fresh anchor;
   * extend (shift) keeps the anchor and adds the left + entered cells to the group.
   * the ONE writer for arrow-key cursor moves (parallels Knowtree's moveCursor)
   */
  moveCursor(node: FileTreeNodeRef, extend: boolean): void;
  /** blank the cursor + all mode flags, with optional overrides (e.g. keep the renamed cell) */
  resetFocus(overrides?: Partial<FileTreeFocusNode>): void;

  /**
   * shift-range (seeded from `anchorFallback` — the active file — when nothing is
   * selected), meta-toggle, or plain single-select
   */
  select(path: string, visiblePaths: string[], modifiers: { shift: boolean; meta: boolean }, anchorFallback?: string | null): void;
  /** modeless: selection clears on open-a-file and on empty-background click */
  clearSelection(): void;

  openContextMenu(node: FileTreeNodeRef, x: number, y: number): void;
  closeContextMenu(): void;
}

export function createFileTreeState(): FileTreeState {
  const focusNode: Writable<FileTreeFocusNode> = writable(initialFocusNode());
  const renameValue: Writable<string> = writable('');
  const contextMenu: Writable<ContextMenuState> = writable({
    visible: false,
    type: '',
    position: { x: 0, y: 0 },
  });
  const sel = createTreeSelection();                    // shared: group + shift-anchor + select
  const selected: Writable<Set<string>> = sel.selected;
  const selectAnchor: Writable<string | null> = sel.selectAnchor;
  const dragOverPath: Writable<string | null> = writable(null);

  return {
    ...createNameHints(),                                 // shared: the taken-name pills
    focusNode,
    renameValue,
    contextMenu,
    selected,
    selectAnchor,
    dragOverPath,

    cursorTo(node: FileTreeNodeRef): void {
      focusNode.update((f: FileTreeFocusNode): FileTreeFocusNode => ({
        ...f,
        path: node.path,
        name: node.name,
        type: node.type,
      }));
    },

    hoverCursor(node: FileTreeNodeRef): void {
      const f: FileTreeFocusNode = get(focusNode);
      if (f.isRenamingNode || f.isCreatingNewNode || f.isMovingNode) return;
      if (f.path === node.path) return;
      focusNode.set({ ...f, path: node.path, name: node.name, type: node.type });
    },

    moveCursor(node: FileTreeNodeRef, extend: boolean): void {
      if (extend) {
        const group: Set<string> = new Set(get(selected));
        const cur: string = get(focusNode).path;
        if (cur) group.add(cur);        // keep the cell we're leaving
        group.add(node.path);           // add the cell we're moving to
        selected.set(group);            // shift keeps the anchor origin
      } else {
        sel.clearSelected();            // plain move drops the group
        selectAnchor.set(node.path);    // commit a fresh range anchor
      }
      focusNode.update((f: FileTreeFocusNode): FileTreeFocusNode => ({
        ...f, path: node.path, name: node.name, type: node.type,
      }));
    },

    resetFocus(overrides: Partial<FileTreeFocusNode> = {}): void {
      focusNode.set(initialFocusNode(overrides));
    },

    select(path: string, visiblePaths: string[], modifiers: { shift: boolean; meta: boolean }, anchorFallback: string | null = null): void {
      sel.select(path, visiblePaths, modifiers, anchorFallback); // group + shift-anchor (shared core)
    },

    clearSelection(): void {
      sel.clearSelected();
      sel.selectAnchor.set(null); // FileTree also drops the anchor on clear
    },

    openContextMenu(node: FileTreeNodeRef, x: number, y: number): void {
      contextMenu.set({
        visible: true,
        type: node.type,
        nodePath: node.path,
        nodeName: node.name,
        nodeType: node.type,
        position: { x, y },
      });
    },

    closeContextMenu(): void {
      contextMenu.update((m: ContextMenuState): ContextMenuState => ({
        ...m,
        visible: false,
        position: { x: 0, y: 0 },
      }));
    },
  };
}
