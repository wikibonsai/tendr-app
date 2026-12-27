/**
 * the file tree as FileTree builds it over an in-mem vault, and the row hit test the tree's
 * drops resolve the pointer through (drag.ts rowAt reads `document.elementFromPoint`, which
 * jsdom has no layout for)
 */
import { vi } from 'vitest';

import { twine } from '@wikibonsai/synth-core';

import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { listToTree } from '$lib/gui/tools/tree/file/utils';

/** the file tree FileTree builds over the vault: every file, and every folder above one */
export function vaultTree(files: Map<string, string>): FileSystemNode {
  const entries: Map<string, { path: string; name: string; isFolder: boolean }> = new Map();
  for (const file of files.keys()) {
    entries.set(file, { path: file, name: twine.basename(file), isFolder: false });
    for (let dir: string = twine.dirname(file); dir !== '/vault'; dir = twine.dirname(dir)) {
      entries.set(dir, { path: dir, name: twine.basename(dir), isFolder: true });
    }
  }
  return { path: '/vault', name: 'vault', type: 'folder', children: listToTree([...entries.values()]), expanded: true };
}

/** where every stubbed row sits */
export const ROW_RECT: DOMRect = { left: 10, top: 20, right: 110, bottom: 40, width: 100, height: 20 } as DOMRect;

/** the tree row under the pointer: `document.elementFromPoint` answers with this row at ROW_RECT, or with no row (blank tree space) */
export function stubRowAt(row: { path: string; type: 'file' | 'folder' } | null): void {
  const rowEl: { getAttribute(a: string): string | null; getBoundingClientRect(): DOMRect } | null = row === null ? null : {
    getAttribute: (a: string): string | null => (a === 'data-fe-path' ? row.path : a === 'data-fe-type' ? row.type : null),
    getBoundingClientRect: (): DOMRect => ROW_RECT,
  };
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = vi.fn(() => ({
    closest: (sel: string): typeof rowEl => (sel === '[data-fe-path]' ? rowEl : null),
  }));
}
