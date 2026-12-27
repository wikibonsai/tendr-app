/**
 * a file tree row's rename input: it edits the draft the tree state holds, so the row keeps
 * its disk name while the user types, and Enter hands the typed name to FileTree
 */
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { get } from 'svelte/store';

import FileTreeNode from '$lib/gui/tools/tree/file/FileTreeNode.svelte';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

interface RenamingRow {
  node: FileSystemNode;
  treeState: FileTreeState;
  input: HTMLInputElement;
  onaction: Mock;
  close(): void;
}

/** a row (notes.md unless given) with its rename input open, holding `draft` */
function renamingRow(
  draft: string,
  node: FileSystemNode = { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
): RenamingRow {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const treeState: FileTreeState = createFileTreeState();
  treeState.resetFocus({ path: node.path, name: node.name, type: node.type, isRenamingNode: true });
  treeState.renameValue.set(draft);
  const onaction: Mock = vi.fn();
  const app = mount(FileTreeNode, {
    target,
    props: { fileNode: node, treeState, onaction, onhandlepress: (): void => {} },
    context: new Map([['hover', {}]]),
  });
  flushSync();
  const input: HTMLInputElement = target.querySelector('input')!;
  return {
    node,
    treeState,
    input,
    onaction,
    close: (): void => {
      unmount(app);
      target.remove();
    },
  };
}

/** a new row with its create input open, as New File or New Folder seeds it */
function creatingRow(node: FileSystemNode): RenamingRow {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const treeState: FileTreeState = createFileTreeState();
  treeState.resetFocus({ id: node.id, path: node.path, name: node.name, type: node.type, isCreatingNewNode: true });
  const onaction: Mock = vi.fn();
  const app = mount(FileTreeNode, {
    target,
    props: { fileNode: node, treeState, onaction, onhandlepress: (): void => {} },
    context: new Map([['hover', {}]]),
  });
  flushSync();
  const input: HTMLInputElement = target.querySelector('input')!;
  return {
    node,
    treeState,
    input,
    onaction,
    close: (): void => {
      unmount(app);
      target.remove();
    },
  };
}

function type(input: HTMLInputElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

describe('a file tree row renaming', () => {

  it('happy path: the input holds the draft the tree state holds', () => {
    const row: RenamingRow = renamingRow('draft.md');
    expect(row.input.value).toBe('draft.md');
    row.close();
  });

  it('happy path: typing changes the draft, and the row keeps its disk name', () => {
    const row: RenamingRow = renamingRow('notes.md');
    type(row.input, 'typed.md');
    expect(get(row.treeState.renameValue)).toBe('typed.md');
    expect(row.node.name).toBe('notes.md');
    row.close();
  });

  it('happy path: Enter hands the typed name to FileTree', () => {
    const row: RenamingRow = renamingRow('notes.md');
    type(row.input, 'typed.md');
    row.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(row.onaction).toHaveBeenCalledWith({ type: 'renameNode', path: '/vault/notes.md', newName: 'typed.md' });
    row.close();
  });

});

describe('a file tree row opening its name input selects what typing replaces', () => {

  it('happy path: rename selects the name before .md, so typing keeps the extension', () => {
    const row: RenamingRow = renamingRow('notes.md');
    expect([row.input.selectionStart, row.input.selectionEnd]).toEqual([0, 5]);
    row.close();
  });

  it('happy path: New File selects untitled of untitled.md', () => {
    const row: RenamingRow = creatingRow({ id: 'new-file', path: '/vault/untitled.md', name: 'untitled.md', type: 'file' });
    expect([row.input.selectionStart, row.input.selectionEnd]).toEqual([0, 8]);
    row.close();
  });

  it('edge: New Folder selects the whole name', () => {
    const row: RenamingRow = creatingRow({ id: 'new-folder', path: '/vault/New Folder', name: 'New Folder', type: 'folder' });
    expect([row.input.selectionStart, row.input.selectionEnd]).toEqual([0, 10]);
    row.close();
  });

  it('edge: a folder rename selects the whole name, dots included', () => {
    const row: RenamingRow = renamingRow('v1.2', { path: '/vault/v1.2', name: 'v1.2', type: 'folder' });
    expect([row.input.selectionStart, row.input.selectionEnd]).toEqual([0, 4]);
    row.close();
  });

});
