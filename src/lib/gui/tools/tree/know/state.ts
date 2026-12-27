/**
 * per-instance Knowtree UI state.
 *
 * One instance per Knowtree pane, created by Knowtree.svelte and handed to each
 * virtualized row as a single stable `treeState` prop. Rows subscribe to the stores
 * they care about, so sibling-state changes (selection, drag, rename) never
 * churn every mounted row's props.
 *
 * Pure state transitions live here (testable); service-touching orchestration
 * (navigate / fileOps / dnd zones) stays in Knowtree.svelte
 */

import { derived, get, writable, type Readable, type Writable } from 'svelte/store';
import { createTreeSelection } from '../tree-state';
import { createNameHints, type NameHints } from '../taken-name';
import { prepareDrag, type DropPosition } from './drag';

export type KnowtreeCreateMode = 'leaf' | 'branch';

export interface KnowtreeCtxMenu {
  visible: boolean;
  x: number;
  y: number;
  nodeName: string;
}

/** the name-hint pills ride along from the shared tree state (taken-name.ts) */
export interface KnowtreeState extends NameHints {
  /** the multi-select group */
  selected: Writable<Set<string>>;
  /** the cursor — moved by arrows, clicks, AND hover */
  lastSelected: Writable<string | null>;
  /** the shift-range anchor — set only by committing (non-shift) selections, NEVER by hover */
  selectAnchor: Writable<string | null>;
  collapsed: Writable<Set<string>>;
  draggedNode: Writable<string | null>;
  dropTarget: Writable<string | null>;
  dropPosition: Writable<DropPosition | null>;
  renameTarget: Writable<string | null>;
  renameValue: Writable<string>;
  createMode: Writable<KnowtreeCreateMode | null>;
  createTarget: Writable<string | null>;
  /** the name typed into the open create input */
  createValue: Writable<string>;
  ctxMenu: Writable<KnowtreeCtxMenu>;
  /** suppress link hover-preview while dragging or with the context menu open */
  hoverSuppressed: Readable<boolean>;

  /**
   * click/handle selection: shift-range (from the anchor, else `anchorFallback`),
   * meta-toggle, or plain single-select; commits a new anchor unless shift
   */
  select(name: string, visibleIds: string[], modifiers: { shift: boolean; meta: boolean }, anchorFallback?: string | null): void;
  /**
   * hovering a cell takes over the cursor + a size-<=1 selection, but leaves a
   * real multi-select group intact; no-op while a rename/create input is open
   */
  hoverCursor(name: string): void;
  /**
   * keyboard arrow move: plain single-selects + commits a fresh anchor;
   * extend keeps the anchor and adds the left + entered cells to the group
   */
  moveCursor(name: string, extend: boolean): void;
  /** the open path: clears any handle selection, commits cursor + anchor */
  cursorTo(name: string): void;
  /** carry selection to a cell (post-rename) without touching the anchor */
  selectOnly(name: string): void;
  /** clear the group; the cursor stays where it is */
  clearSelection(): void;

  toggleCollapse(name: string): void;
  expandAll(): void;

  /**
   * evaluated at the drag threshold: collapse-or-keep the group per prepareDrag,
   * mark the dragged node, hide the link hover, return the item names being dragged
   */
  beginDrag(name: string): string[];
  setDrop(target: string, position: DropPosition): void;
  clearDrop(): void;
  resetDrag(): void;

  /** open the rename input; `value` reopens it prefilled with an attempted name */
  startRename(name: string, value?: string): void;
  cancelRename(): void;
  /** consume the rename: returns the trimmed commit, or null if empty/unchanged; always clears */
  takeRename(): { oldName: string; newName: string } | null;

  /** open the create input; `value` reopens it prefilled with an attempted name */
  startCreate(mode: KnowtreeCreateMode, target?: string | null, value?: string): void;
  cancelCreate(): void;
  /** consume the create mode/target/typed name; null if no create is in progress; always clears */
  takeCreate(): { mode: KnowtreeCreateMode; target: string | null; value: string } | null;

  /** open the context menu on a node and hide the link hover, which would linger under the menu */
  openCtxMenu(name: string, x: number, y: number): void;
  closeCtxMenu(): void;
}

export interface KnowtreeStateDeps {
  /** the collapsed branches a pane restores from its saved view state */
  initialCollapsed: Iterable<string>;
  /** hide the link hover preview (the shared hover service) */
  hideHover: () => void;
}

/**
 * resolve which node an inline create should attach under.
 *
 * Priority: an explicit ctx-menu target, else the committed selection (selectAnchor),
 * else the active editor file. CRUCIALLY, a pick that is NOT a live tree node — a
 * stale node left by rapid add/rm, or an active file that isn't in the tree — falls back
 * to `null` (root-level). Without this, the create input would target a node the tree
 * walk never renders, so no input appears at all and "add" silently does nothing.
 * `isKnown` answers whether a name is a current node in the tree
 */
export function resolveCreateTarget(
  createTarget: string | null,
  selectAnchor: string | null,
  activeFilename: string | null,
  isKnown: (name: string) => boolean,
): string | null {
  const pick: string | null = createTarget || selectAnchor || activeFilename || null;
  if (pick === null) return null;
  return isKnown(pick) ? pick : null;
}

export function createKnowtreeState(deps: KnowtreeStateDeps): KnowtreeState {
  const sel = createTreeSelection();                       // shared: group + shift-anchor + select
  const selected: Writable<Set<string>> = sel.selected;
  const lastSelected: Writable<string | null> = writable(null); // Knowtree's own cursor (hover/arrows)
  const selectAnchor: Writable<string | null> = sel.selectAnchor;
  const collapsed: Writable<Set<string>> = writable(new Set(deps.initialCollapsed));
  const draggedNode: Writable<string | null> = writable(null);
  const dropTarget: Writable<string | null> = writable(null);
  const dropPosition: Writable<DropPosition | null> = writable(null);
  const renameTarget: Writable<string | null> = writable(null);
  const renameValue: Writable<string> = writable('');
  const createMode: Writable<KnowtreeCreateMode | null> = writable(null);
  const createTarget: Writable<string | null> = writable(null);
  const createValue: Writable<string> = writable('');
  const ctxMenu: Writable<KnowtreeCtxMenu> = writable({ visible: false, x: 0, y: 0, nodeName: '' });

  const hoverSuppressed: Readable<boolean> = derived(
    [draggedNode, ctxMenu],
    ([$draggedNode, $ctxMenu]: [string | null, KnowtreeCtxMenu]): boolean =>
      $draggedNode !== null || $ctxMenu.visible,
  );

  return {
    ...createNameHints(),                                    // shared: the taken-name pills
    selected,
    lastSelected,
    selectAnchor,
    collapsed,
    draggedNode,
    dropTarget,
    dropPosition,
    renameTarget,
    renameValue,
    createMode,
    createTarget,
    createValue,
    ctxMenu,
    hoverSuppressed,

    select(name: string, visibleIds: string[], modifiers: { shift: boolean; meta: boolean }, anchorFallback: string | null = null): void {
      sel.select(name, visibleIds, modifiers, anchorFallback); // group + shift-anchor (shared core)
      lastSelected.set(name);                                  // cursor always moves to the acted cell
    },

    hoverCursor(name: string): void {
      if (get(renameTarget) || get(createMode)) return;
      lastSelected.set(name);
      if (get(selected).size <= 1) selected.set(new Set([name]));
    },

    moveCursor(name: string, extend: boolean): void {
      if (extend) {
        const group: Set<string> = new Set(get(selected));
        const cur: string | null = get(lastSelected);
        if (cur) group.add(cur);   // keep the cell we're leaving
        group.add(name);           // add the cell we're moving to
        selected.set(group);
      } else {
        selected.set(new Set([name]));
        selectAnchor.set(name);    // plain move commits a fresh anchor
      }
      lastSelected.set(name);
    },

    cursorTo(name: string): void {
      selected.set(new Set());
      lastSelected.set(name);
      selectAnchor.set(name);
    },

    selectOnly(name: string): void {
      selected.set(new Set([name]));
      lastSelected.set(name);
    },

    clearSelection(): void {
      sel.clearSelected();
    },

    toggleCollapse(name: string): void {
      collapsed.update((cur: Set<string>): Set<string> => {
        const next: Set<string> = new Set(cur);
        if (next.has(name)) next.delete(name);
        else next.add(name);
        return next;
      });
    },

    expandAll(): void {
      collapsed.set(new Set());
    },

    beginDrag(name: string): string[] {
      const result = prepareDrag(name, get(selected));
      selected.set(result.selected);
      draggedNode.set(result.draggedNode);
      deps.hideHover();
      return Array.from(result.selected.size > 0 ? result.selected : [name]);
    },

    setDrop(target: string, position: DropPosition): void {
      dropPosition.set(position);
      dropTarget.set(target);
    },

    clearDrop(): void {
      dropTarget.set(null);
      dropPosition.set(null);
    },

    resetDrag(): void {
      draggedNode.set(null);
      dropTarget.set(null);
      dropPosition.set(null);
    },

    startRename(name: string, value: string = name): void {
      renameTarget.set(name);
      renameValue.set(value);
    },

    cancelRename(): void {
      renameTarget.set(null);
      renameValue.set('');
    },

    takeRename(): { oldName: string; newName: string } | null {
      const oldName: string | null = get(renameTarget);
      const newName: string = get(renameValue).trim();
      renameTarget.set(null);
      renameValue.set('');
      if (!newName || !oldName || newName === oldName) return null;
      return { oldName, newName };
    },

    startCreate(mode: KnowtreeCreateMode, target: string | null = null, value: string = ''): void {
      createMode.set(mode);
      createTarget.set(target);
      createValue.set(value);
    },

    cancelCreate(): void {
      createMode.set(null);
      createTarget.set(null);
      createValue.set('');
    },

    takeCreate(): { mode: KnowtreeCreateMode; target: string | null; value: string } | null {
      const mode: KnowtreeCreateMode | null = get(createMode);
      const target: string | null = get(createTarget);
      const value: string = get(createValue);
      createMode.set(null);
      createTarget.set(null);
      createValue.set('');
      if (!mode) return null;
      return { mode, target, value };
    },

    openCtxMenu(name: string, x: number, y: number): void {
      ctxMenu.set({ visible: true, x, y, nodeName: name });
      deps.hideHover();
    },

    closeCtxMenu(): void {
      ctxMenu.update((m: KnowtreeCtxMenu): KnowtreeCtxMenu => ({ ...m, visible: false }));
    },
  };
}
