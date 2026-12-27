/**
 * the file tree's context menu: what it offers a row, and what it offers the vault root
 * (a right-click on the tree header's vault name, or on the empty space below the rows).
 * Each entry re-dispatches a FileTreeAction through the tree's handler, which carries the
 * right-clicked node
 */

import type { MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';

export type FileCtxAction = 'startCreateNewFile' | 'startCreateNewFolder' | 'startRenameNode' | 'startDeleteNode' | 'reveal';

/**
 * a folder gets the create entries first; a file gets rename, delete and reveal. The vault
 * root is only added to and revealed: it has no entry to rename or delete
 */
export function ctxMenuItems(node: { path: string; type: string }, root: string, act: (action: FileCtxAction) => void): MenuEntry[] {
  const create: MenuEntry[] = [
    { label: 'New File', onclick: (): void => act('startCreateNewFile') },
    { label: 'New Folder', onclick: (): void => act('startCreateNewFolder') },
    { separator: true },
  ];
  const reveal: MenuEntry = { label: REVEAL_LABEL, onclick: (): void => act('reveal') };
  if (node.path === root) return [...create, reveal];
  const edit: MenuEntry[] = [
    { label: 'Rename', onclick: (): void => act('startRenameNode') },
    { label: 'Delete', onclick: (): void => act('startDeleteNode') },
    { separator: true },
    reveal,
  ];
  return node.type === 'folder' ? [...create, ...edit] : edit;
}
