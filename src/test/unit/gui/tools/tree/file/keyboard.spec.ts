import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { createFileKeyboard, type FileKeyboard } from '$lib/gui/tools/tree/file/keyboard';
import { createFileTreeState, type FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

/**
 * `FileTree` keyboard apply step. keys.ts (pure key→action) is tested separately; this
 * pins the APPLY: cursor moves, expand/collapse, open/rename, plus the window gate
 * (confirm-open, pane ownership, in-progress-move Escape)
 */

function makeTree(): FileSystemNode {
  return {
    path: '/vault', name: 'vault', type: 'folder', expanded: true,
    children: [
      { path: '/vault/docs', name: 'docs', type: 'folder', expanded: false, children: [
        { path: '/vault/docs/readme.md', name: 'readme.md', type: 'file' },
      ]},
      { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
    ],
  };
}

interface Harness {
  kbd: FileKeyboard;
  treeState: FileTreeState;
  tree: FileSystemNode;
  invalidate: ReturnType<typeof vi.fn>;
  scrollToKey: ReturnType<typeof vi.fn>;
  commands: { openFile: ReturnType<typeof vi.fn>; startRenameNode: ReturnType<typeof vi.fn>; cancelMove: ReturnType<typeof vi.fn> };
  owns: { value: boolean };
  confirmOpen: { value: boolean };
}

function setup(): Harness {
  const treeState = createFileTreeState();
  const tree = makeTree();
  const invalidate = vi.fn();
  const scrollToKey = vi.fn();
  const commands = { openFile: vi.fn(), startRenameNode: vi.fn(), cancelMove: vi.fn() };
  const owns = { value: true };
  const confirmOpen = { value: false };
  const kbd = createFileKeyboard({
    treeState,
    commands,
    getTree: () => tree,
    invalidate,
    scrollToKey,
    isConfirmOpen: () => confirmOpen.value,
    ownsKeyboard: () => owns.value,
  });
  return { kbd, treeState, tree, invalidate, scrollToKey, commands, owns, confirmOpen };
}

function key(k: string, shift = false): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: k, shiftKey: shift });
}

describe('window gate', () => {

  it('ignores keys while a confirmation modal is open', () => {
    const h = setup();
    h.confirmOpen.value = true;
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.kbd.handleWindowKeydown(key('ArrowUp'));
    expect(get(h.treeState.selected).size).toBe(0);
  });

  it('ignores keys when this pane does not own the keyboard', () => {
    const h = setup();
    h.owns.value = false;
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    h.kbd.handleWindowKeydown(key('ArrowDown'));
    expect(h.scrollToKey).not.toHaveBeenCalled();
  });

  it('Escape cancels an in-progress move from anywhere (even without ownership)', () => {
    const h = setup();
    h.owns.value = false;
    h.treeState.focusNode.update(f => ({ ...f, isMovingNode: true }));
    h.kbd.handleWindowKeydown(key('Escape'));
    expect(h.commands.cancelMove).toHaveBeenCalled();
  });

});

describe('apply', () => {

  it('ArrowDown moves the cursor to the next visible row + reveals it', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    h.kbd.handleWindowKeydown(key('ArrowDown'));
    // docs is collapsed, so next visible after docs is notes.md
    expect(get(h.treeState.focusNode).path).toBe('/vault/notes.md');
    expect(h.scrollToKey).toHaveBeenCalledWith('/vault/notes.md');
  });

  it('ArrowRight expands a collapsed folder', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    h.kbd.handleWindowKeydown(key('ArrowRight'));
    expect(h.tree.children![0].expanded).toBe(true);
    expect(h.invalidate).toHaveBeenCalled();
  });

  it('Space opens the focused file', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.kbd.handleWindowKeydown(key(' '));
    expect(h.commands.openFile).toHaveBeenCalledWith({ path: '/vault/notes.md', name: 'notes.md', newTab: false });
  });

  it('Enter starts a rename on the focused row', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.kbd.handleWindowKeydown(key('Enter'));
    expect(h.commands.startRenameNode).toHaveBeenCalled();
  });

  it('does not act while a create/rename input is open', () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    h.kbd.handleWindowKeydown(key(' '));
    expect(h.commands.openFile).not.toHaveBeenCalled();
  });

});

describe('apply — remaining arms + guards', () => {

  it('ArrowLeft collapses an expanded folder', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    h.kbd.handleWindowKeydown(key('ArrowRight'));   // expand first
    expect(h.tree.children![0].expanded).toBe(true);
    h.kbd.handleWindowKeydown(key('ArrowLeft'));    // then collapse
    expect(h.tree.children![0].expanded).toBe(false);
    expect(h.invalidate).toHaveBeenCalledTimes(2);
  });

  it('shift+ArrowDown extends the selection group', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    h.kbd.handleWindowKeydown(key('ArrowDown', true));
    expect(get(h.treeState.selected).size).toBeGreaterThan(1);
  });

  it('bails when a form control is focused (lets the browser type)', () => {
    const h = setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.kbd.handleWindowKeydown(key(' '));
    expect(h.commands.openFile).not.toHaveBeenCalled();
    input.remove();
  });

  it('is a no-op when there is no tree', () => {
    const treeState = createFileTreeState();
    const scrollToKey = vi.fn();
    const kbd = createFileKeyboard({
      treeState,
      commands: { openFile: vi.fn(), startRenameNode: vi.fn(), cancelMove: vi.fn() },
      getTree: () => null,
      invalidate: vi.fn(),
      scrollToKey,
      isConfirmOpen: () => false,
      ownsKeyboard: () => true,
    });
    expect(() => kbd.handleWindowKeydown(key('ArrowDown'))).not.toThrow();
    expect(scrollToKey).not.toHaveBeenCalled();
  });

  it('an unmapped key has no effect', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.kbd.handleWindowKeydown(key('x'));
    expect(h.commands.openFile).not.toHaveBeenCalled();
    expect(h.commands.startRenameNode).not.toHaveBeenCalled();
    expect(get(h.treeState.focusNode).path).toBe('/vault/notes.md');   // cursor unmoved
  });

});
