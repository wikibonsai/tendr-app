/**
 * the knowledge tree's context menu: what it offers, and opening it on empty space (the file
 * tree's `openContextMenuOnEmptySpace`), so a right-click never reaches the browser's menu
 */

import type { MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
import type { KnowtreeState } from './state';

export type KnowtreeCtxAction = 'createBranch' | 'createLeaf' | 'rename' | 'delete' | 'showLocation';

/** the root is only added to: it has no entry to rename or delete from the tree */
export function ctxMenuItems(name: string, root: string, act: (action: KnowtreeCtxAction, name: string) => void): MenuEntry[] {
  const add: MenuEntry[] = [
    { label: 'New index branch here', onclick: (): void => act('createBranch', name) },
    { label: 'New entry here', onclick: (): void => act('createLeaf', name) },
  ];
  if (name === root) return add;
  return [
    ...add,
    { separator: true },
    { label: 'Rename', onclick: (): void => act('rename', name) },
    { label: 'Delete from tree', onclick: (): void => act('delete', name) },
    { separator: true },
    { label: 'Show location', onclick: (): void => act('showLocation', name) },
  ];
}

export function openEmptySpaceMenu(event: MouseEvent, treeState: KnowtreeState, root: string): void {
  event.preventDefault();
  event.stopPropagation();
  if (root) treeState.openCtxMenu(root, event.clientX, event.clientY);
}
