import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';

import type { TreeNode } from '$lib/gui/tools/tree/know/read';

import { createKnowtreeKeyboard, type KnowtreeKeyboard } from '$lib/gui/tools/tree/know/keyboard';
import { createKnowtreeState, type KnowtreeState } from '$lib/gui/tools/tree/know/state';

/**
 * `Knowtree` keyboard apply + window gate. Pins arrow-nav over the visible list (↑/↓),
 * expand/collapse/hop-to-parent (→/←), activation (Enter rename / Space open), and the
 * gate (confirm-open, pane ownership, Escape cancelling an open create/rename)
 */

function node(children: string[], ancestors: string[]): TreeNode {
  return { children, ancestors } as unknown as TreeNode;
}

/** tree: i.root → [a, i.b]; i.b → [c] */
function nodeMap(): Map<string, TreeNode> {
  return new Map<string, TreeNode>([
    ['i.root', node(['a', 'i.b'], [])],
    ['a', node([], ['i.root'])],
    ['i.b', node(['c'], ['i.root'])],
    ['c', node([], ['i.root', 'i.b'])],
  ]);
}

interface Harness {
  kbd: KnowtreeKeyboard;
  treeState: KnowtreeState;
  navigate: { openByFilename: ReturnType<typeof vi.fn> };
  scrollToKey: ReturnType<typeof vi.fn>;
  cancelCreate: ReturnType<typeof vi.fn>;
  owns: { value: boolean };
  confirmOpen: { value: boolean };
}

function setup(visible: string[] = ['i.root', 'a', 'i.b', 'c']): Harness {
  const treeState = createKnowtreeState({ initialCollapsed: [], hideHover: (): void => {} });
  const navigate = { openByFilename: vi.fn() };
  const scrollToKey = vi.fn();
  const cancelCreate = vi.fn();
  const owns = { value: true };
  const confirmOpen = { value: false };
  const kbd = createKnowtreeKeyboard({
    treeState,
    getVisibleNodes: () => visible,
    getNodeMap: () => nodeMap(),
    getRootName: () => 'i.root',
    navigate,
    scrollToKey,
    isConfirmOpen: () => confirmOpen.value,
    ownsKeyboard: () => owns.value,
    cancelCreate,
  });
  return { kbd, treeState, navigate, scrollToKey, cancelCreate, owns, confirmOpen };
}

function key(k: string, shift = false): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: k, shiftKey: shift });
}

describe('window gate', () => {

  it('ignores keys while a confirmation modal is open', () => {
    const h = setup();
    h.confirmOpen.value = true;
    h.kbd.handleWindowKeydown(key('ArrowDown'));
    expect(get(h.treeState.lastSelected)).toBeNull();
  });

  it('ignores keys when this pane does not own the keyboard', () => {
    const h = setup();
    h.owns.value = false;
    h.kbd.handleWindowKeydown(key('ArrowDown'));
    expect(get(h.treeState.lastSelected)).toBeNull();
  });

  it('Escape cancels an open create (even without ownership)', () => {
    const h = setup();
    h.owns.value = false;
    h.treeState.startCreate('leaf', 'a');
    h.kbd.handleWindowKeydown(key('Escape'));
    expect(h.cancelCreate).toHaveBeenCalled();
  });

  it('Escape cancels an open rename', () => {
    const h = setup();
    h.treeState.startRename('a');
    h.kbd.handleWindowKeydown(key('Escape'));
    expect(get(h.treeState.renameTarget)).toBeNull();
  });

});

describe('arrow nav', () => {

  it('ArrowDown from nothing selects the first non-root visible node', () => {
    const h = setup();
    h.kbd.handleWindowKeydown(key('ArrowDown'));
    expect(get(h.treeState.lastSelected)).toBe('a');
    expect(h.scrollToKey).toHaveBeenCalledWith('a');
  });

  it('ArrowDown then ArrowDown advances the cursor', () => {
    const h = setup();
    h.kbd.handleWindowKeydown(key('ArrowDown'));   // → a
    h.kbd.handleWindowKeydown(key('ArrowDown'));   // → i.b
    expect(get(h.treeState.lastSelected)).toBe('i.b');
  });

  it('ArrowUp moves back up', () => {
    const h = setup();
    h.treeState.moveCursor('i.b', false);
    h.kbd.handleWindowKeydown(key('ArrowUp'));
    expect(get(h.treeState.lastSelected)).toBe('a');
  });

  it('Escape clears an active selection', () => {
    const h = setup();
    h.treeState.selectOnly('a');
    h.kbd.handleWindowKeydown(key('Escape'));
    expect(get(h.treeState.selected).size).toBe(0);
  });

});

describe('expand / collapse / parent-hop', () => {

  it('ArrowRight expands a collapsed branch', () => {
    const h = setup();
    h.treeState.collapsed.set(new Set(['i.b']));
    h.treeState.moveCursor('i.b', false);
    h.kbd.handleWindowKeydown(key('ArrowRight'));
    expect(get(h.treeState.collapsed).has('i.b')).toBe(false);
  });

  it('ArrowLeft collapses an expanded branch', () => {
    const h = setup();
    h.treeState.moveCursor('i.b', false);   // i.b expanded (not in collapsed)
    h.kbd.handleWindowKeydown(key('ArrowLeft'));
    expect(get(h.treeState.collapsed).has('i.b')).toBe(true);
  });

  it('ArrowLeft on a leaf hops to its parent', () => {
    const h = setup();
    h.treeState.moveCursor('c', false);   // c's parent is i.b
    h.kbd.handleWindowKeydown(key('ArrowLeft'));
    expect(get(h.treeState.lastSelected)).toBe('i.b');
  });

});

describe('activation', () => {

  it('Enter starts a rename on the cursor', () => {
    const h = setup();
    h.treeState.moveCursor('a', false);
    h.kbd.handleWindowKeydown(key('Enter'));
    expect(get(h.treeState.renameTarget)).toBe('a');
  });

  it('Space opens the cursor note', () => {
    const h = setup();
    h.treeState.moveCursor('a', false);
    h.kbd.handleWindowKeydown(key(' '));
    expect(h.navigate.openByFilename).toHaveBeenCalledWith('a', { newTab: false, focusEditor: false });
  });

  it('Shift+Space opens in a new tab', () => {
    const h = setup();
    h.treeState.moveCursor('a', false);
    h.kbd.handleWindowKeydown(key(' ', true));
    expect(h.navigate.openByFilename).toHaveBeenCalledWith('a', { newTab: true, focusEditor: false });
  });

});
