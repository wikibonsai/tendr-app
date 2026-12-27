import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import type { MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
import { ctxMenuItems } from '$lib/gui/tools/tree/file/ctx-menu';
import type { FileCtxAction } from '$lib/gui/tools/tree/file/ctx-menu';
import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';

const ROOT: string = '/vault';

function labels(node: { path: string; type: string }): string[] {
  return ctxMenuItems(node, ROOT, vi.fn()).flatMap((e: MenuEntry): string[] => ('label' in e ? [e.label] : []));
}

describe('ctxMenuItems', () => {

  it('a file row gets rename, delete and reveal', () => {
    expect(labels({ path: '/vault/notes.md', type: 'file' })).toEqual(['Rename', 'Delete', REVEAL_LABEL]);
  });

  it('a folder row adds the create entries before them', () => {
    expect(labels({ path: '/vault/docs', type: 'folder' })).toEqual(['New File', 'New Folder', 'Rename', 'Delete', REVEAL_LABEL]);
  });

  it('the vault root is only added to and revealed: it has no rename or delete', () => {
    expect(labels({ path: ROOT, type: 'folder' })).toEqual(['New File', 'New Folder', REVEAL_LABEL]);
  });

  it('an item runs its action', () => {
    const act: Mock<(action: FileCtxAction) => void> = vi.fn();
    const item: MenuEntry | undefined = ctxMenuItems({ path: '/vault/docs', type: 'folder' }, ROOT, act).find((e: MenuEntry): boolean => 'label' in e && e.label === 'New Folder');
    (item as { onclick: () => void }).onclick();
    expect(act).toHaveBeenCalledWith('startCreateNewFolder');
  });

});
