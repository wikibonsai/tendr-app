/**
 * the `FileTree` keyboard handling — the window-level key gate + the apply step.
 *
 * `keys.ts` is the PURE key→action map (tested there); this is where an action is
 * APPLIED to the live tree: cursor moves, expand/collapse, open/rename/cancel-move.
 * It lives at the window level (so a background tree can't hijack the editor's arrows)
 * but is gated to the owning pane via the injected `ownsKeyboard` (see tree-keyboard.ts).
 *
 * Extracted from FileTree.svelte so the component just binds `handleWindowKeydown`.
 * Reactive/service values (the live tree, confirm-open, pane ownership, the scroller)
 * come in as accessors, keeping this a plain, unit-testable factory
 */

import { get } from 'svelte/store';
import type { FileSystemNode } from './types';
import type { FileTreeState } from './state';
import type { FileCommands } from './commands';
import { treeToList, findNodeByPath } from './utils';
import { getKeyAction } from './keys';
import { isEditableTarget } from '../tree-keyboard';

export interface FileKeyboardDeps {
  treeState: FileTreeState;
  commands: {
    openFile: FileCommands['openFile'];
    startRenameNode: FileCommands['startRenameNode'];
    cancelMove: FileCommands['cancelMove'];
  };
  getTree: () => FileSystemNode | null;
  /** kick Svelte reactivity after an in-place expand/collapse */
  invalidate: () => void;
  /** reveal an off-window row after an arrow move (VirtualTree scrollToKey) */
  scrollToKey: (key: string) => void;
  /** a confirmation modal owns the keyboard — bail so Enter can't start a rename, etc */
  isConfirmOpen: () => boolean;
  /** does this pane own arrow-nav right now (see tree-keyboard.paneOwnsKeyboard) */
  ownsKeyboard: () => boolean;
}

export interface FileKeyboard {
  handleWindowKeydown(event: KeyboardEvent): void;
}

export function createFileKeyboard(deps: FileKeyboardDeps): FileKeyboard {
  const { treeState, commands, getTree, invalidate, scrollToKey, isConfirmOpen, ownsKeyboard } = deps;
  const { focusNode } = treeState;

  function apply(event: KeyboardEvent): void {
    const focus = get(focusNode);
    if (focus.isCreatingNewNode || focus.isRenamingNode) return;
    // don't hijack typing keys (Space opens / Enter renames) when a form control is
    // focused — e.g. the show-hidden checkbox in settings; let the browser handle them.
    if (isEditableTarget(document.activeElement)) return;

    const tree: FileSystemNode | null = getTree();
    if (!tree) return;
    const visibleNodes: FileSystemNode[] = treeToList(tree);
    const currentIndex: number = visibleNodes.findIndex(n => n.path === focus.path);

    const action = getKeyAction(event.key, currentIndex, visibleNodes, tree.path, event.shiftKey);
    if (!action) return;
    event.preventDefault();

    switch (action.type) {
      case 'moveFocus':
        // ONE writer for the cursor transition: plain drops the group + commits a fresh
        // anchor; shift extends the group + keeps the anchor origin (see store.moveCursor).
        treeState.moveCursor({ path: action.path, name: action.name, type: action.nodeType }, event.shiftKey);
        scrollToKey(action.path);   // reveal off-window rows (windowed: not in the DOM to scrollIntoView)
        break;
      case 'expand': {
        const node = findNodeByPath(tree, action.path);
        if (node && !node.expanded) { node.expanded = true; invalidate(); }
        break;
      }
      case 'collapse': {
        const node = findNodeByPath(tree, action.path);
        if (node?.expanded) { node.expanded = false; invalidate(); }
        break;
      }
      case 'open':
        commands.openFile({ path: action.path, name: action.name, newTab: action.newTab });
        break;
      case 'toggleFolder': {
        const node = findNodeByPath(tree, action.path);
        if (node) { node.expanded = !node.expanded; invalidate(); }
        break;
      }
      case 'rename':
        commands.startRenameNode();
        break;
      case 'cancelMove':
        if (get(focusNode).isMovingNode) commands.cancelMove();
        break;
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    // a confirmation modal owns the keyboard — don't let Enter start a rename, etc.
    if (isConfirmOpen()) return;
    // cancelling an in-progress move is allowed from anywhere
    if (event.key === 'Escape' && get(focusNode).isMovingNode) {
      commands.cancelMove();
      return;
    }
    // arrow-nav / tree keys only when this pane owns the keyboard
    if (!ownsKeyboard()) return;
    apply(event);
  }

  return { handleWindowKeydown };
}
