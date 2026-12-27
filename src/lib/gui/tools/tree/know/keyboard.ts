/**
 * the `Knowtree` keyboard handling — the window-level key gate + the apply step. Sibling of
 * `file/keyboard.ts`.
 *
 * Unlike the file tree (whose key→action map is the pure `file/keys.ts`), the knowtree's
 * arrow-nav is inherently knowtree-ancestry-shaped (↑/↓ over the visible list, →/← expand /
 * collapse / hop-to-parent), so the apply lives here rather than in a pure map. Activation
 * (Enter/F2/Space) still routes through the shared `getTreeActivateAction`.
 *
 * Lives at the window level (a background tree can't hijack the editor's arrows) but is
 * gated to the owning pane via the injected `ownsKeyboard` (see tree-keyboard.ts). Extracted
 * from Knowtree.svelte so the component just binds `handleWindowKeydown`; caudex-derived
 * values (visible nodes, nodeMap, root) and services come in as accessors
 */

import { get } from 'svelte/store';

import type { TreeNode } from './read';
import type { KnowtreeState } from './state';
import { getTreeActivateAction } from '../tree-keys';

export interface KnowtreeKeyboardDeps {
  treeState: KnowtreeState;
  /** visible node names in tree order (respects collapse) */
  getVisibleNodes: () => string[];
  getNodeMap: () => Map<string, TreeNode>;
  getRootName: () => string;
  navigate: { openByFilename: (name: string, opts?: { newTab?: boolean; focusEditor?: boolean }) => void };
  /** reveal an off-window row (VirtualTree scrollToKey) */
  scrollToKey: (name: string) => void;
  /** a confirmation modal owns the keyboard — bail */
  isConfirmOpen: () => boolean;
  /** does this pane own arrow-nav right now (see tree-keyboard.paneOwnsKeyboard) */
  ownsKeyboard: () => boolean;
  /** cancel an in-progress inline create (clears the component's input too) */
  cancelCreate: () => void;
}

export interface KnowtreeKeyboard {
  handleWindowKeydown(event: KeyboardEvent): void;
}

export function createKnowtreeKeyboard(deps: KnowtreeKeyboardDeps): KnowtreeKeyboard {
  const { treeState, getVisibleNodes, getNodeMap, getRootName, navigate, scrollToKey, isConfirmOpen, ownsKeyboard, cancelCreate } = deps;
  const { lastSelected, selected, collapsed, renameTarget, createMode } = treeState;

  function apply(event: KeyboardEvent): void {
    // while an inline create/rename input is open, let it own the keys
    if (get(renameTarget) || get(createMode)) return;
    if (event.key === 'Escape' && get(selected).size > 0) {
      treeState.clearSelection();
      return;
    }
    const rootName = getRootName();
    // arrow up/down move the cursor through the visible nodes. plain = single
    // select; shift = extend the selection group (add the newly-moved-to cell).
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const visible: string[] = getVisibleNodes().filter((n) => n !== rootName);
      if (visible.length === 0) return;
      event.preventDefault();
      const last = get(lastSelected);
      const cur: number = last ? visible.indexOf(last) : -1;
      const next: number = event.key === 'ArrowDown'
                         ? (cur < 0 ? 0 : Math.min(cur + 1, visible.length - 1))
                         : (cur < 0 ? 0 : Math.max(cur - 1, 0));
      const name: string = visible[next];
      treeState.moveCursor(name, event.shiftKey);
      scrollToKey(name);
      return;
    }
    // ←/→ mirror the file tree: → expands the focused branch's caret, ← collapses it —
    // or hops to the parent when already collapsed / a leaf.
    const last = get(lastSelected);
    if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && last) {
      const node = getNodeMap().get(last);
      if (!node) return;
      event.preventDefault();
      const hasKids: boolean = node.children.length > 0;
      if (event.key === 'ArrowRight') {
        if (hasKids && get(collapsed).has(last)) treeState.toggleCollapse(last);
      } else if (hasKids && !get(collapsed).has(last)) {
        treeState.toggleCollapse(last);
      } else {
        const parent: string | undefined = node.ancestors[node.ancestors.length - 1];
        if (parent && parent !== rootName) {
          treeState.moveCursor(parent, false);
          scrollToKey(parent);
        }
      }
      return;
    }
    // shared tree activation (see tree-keys.ts, matches the file tree): Enter/F2 edit the
    // name, Space opens the note (Shift+Space → new tab). Every knowtree node is an openable
    // file (branches are index files; collapse lives on the arrow keys), so isContainer=false.
    if (last) {
      const act = getTreeActivateAction(event.key, { shift: event.shiftKey, isContainer: false });
      if (!act) return;
      event.preventDefault();
      if (act.type === 'rename') {
        treeState.startRename(last);
      } else if (act.type === 'open') {
        navigate.openByFilename(last, { newTab: act.newTab, focusEditor: false });
      } else if (act.type === 'toggle') {
        treeState.toggleCollapse(last);
      }
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    // a confirmation modal owns the keyboard — don't act on tree keys while it's open.
    if (isConfirmOpen()) return;
    // an open inline create/rename input must swallow Escape even if focus has drifted off
    // it — otherwise Escape leaks to the OS and minimizes the app. Runs BEFORE the ownsKeyboard
    // gate because a blurred input may no longer "own" the keyboard.
    if (event.key === 'Escape' && (get(createMode) || get(renameTarget))) {
      event.preventDefault();
      event.stopPropagation();
      if (get(createMode)) cancelCreate();
      else treeState.cancelRename();
      return;
    }
    if (!ownsKeyboard()) return;
    apply(event);
  }

  return { handleWindowKeydown };
}
