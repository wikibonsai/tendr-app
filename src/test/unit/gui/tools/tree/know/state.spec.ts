import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import { createKnowtreeState, resolveCreateTarget, type KnowtreeState } from '$lib/gui/tools/tree/know/state';

/**
 * per-instance Knowtree UI state: selection/cursor/anchor, collapse, drag,
 * rename, create, and context-menu transitions. These specs pin the exact
 * semantics of each transition
 */
describe('knowtree state', () => {

  let treeState: KnowtreeState;
  let hideHover: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    hideHover = vi.fn<() => void>();
    treeState = createKnowtreeState({ initialCollapsed: [], hideHover });
  });

  describe('init', () => {

    it('starts empty', () => {
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.lastSelected)).toBeNull();
      expect(get(treeState.selectAnchor)).toBeNull();
      expect(get(treeState.collapsed).size).toBe(0);
      expect(get(treeState.draggedNode)).toBeNull();
      expect(get(treeState.dropTarget)).toBeNull();
      expect(get(treeState.dropPosition)).toBeNull();
      expect(get(treeState.renameTarget)).toBeNull();
      expect(get(treeState.renameValue)).toBe('');
      expect(get(treeState.createMode)).toBeNull();
      expect(get(treeState.createTarget)).toBeNull();
      expect(get(treeState.ctxMenu).visible).toBe(false);
      expect(get(treeState.hoverSuppressed)).toBe(false);
    });

    it('seeds collapsed from the constructor (restored view state)', () => {
      const seeded: KnowtreeState = createKnowtreeState({ initialCollapsed: ['a', 'b'], hideHover });
      expect(get(seeded.collapsed)).toEqual(new Set(['a', 'b']));
    });

  });

  describe('select()', () => {

    const visible: string[] = ['a', 'b', 'c', 'd'];

    it('plain: single-selects, commits cursor + anchor', () => {
      treeState.select('b', visible, { shift: false, meta: false });
      expect(get(treeState.selected)).toEqual(new Set(['b']));
      expect(get(treeState.lastSelected)).toBe('b');
      expect(get(treeState.selectAnchor)).toBe('b');
    });

    it('meta: toggles membership, commits a new anchor', () => {
      treeState.select('b', visible, { shift: false, meta: false });
      treeState.select('d', visible, { shift: false, meta: true });
      expect(get(treeState.selected)).toEqual(new Set(['b', 'd']));
      expect(get(treeState.selectAnchor)).toBe('d');
      treeState.select('b', visible, { shift: false, meta: true });
      expect(get(treeState.selected)).toEqual(new Set(['d']));
    });

    it('shift: ranges from the anchor, keeps the anchor', () => {
      treeState.select('a', visible, { shift: false, meta: false });
      treeState.select('c', visible, { shift: true, meta: false });
      expect(get(treeState.selected)).toEqual(new Set(['a', 'b', 'c']));
      expect(get(treeState.selectAnchor)).toBe('a');   // shift never moves the anchor
      expect(get(treeState.lastSelected)).toBe('c');   // cursor always moves to the acted cell
    });

    it('shift with no anchor falls back to the provided anchor (active file)', () => {
      treeState.select('c', visible, { shift: true, meta: false }, 'a');
      expect(get(treeState.selected)).toEqual(new Set(['a', 'b', 'c']));
    });

    it('shift with no anchor and no fallback leaves the group, moves the cursor', () => {
      treeState.select('c', visible, { shift: true, meta: false });
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.lastSelected)).toBe('c');
    });

  });

  describe('hoverCursor()', () => {

    it('moves the cursor and takes over a size-<=1 selection', () => {
      treeState.hoverCursor('b');
      expect(get(treeState.lastSelected)).toBe('b');
      expect(get(treeState.selected)).toEqual(new Set(['b']));
    });

    it('leaves a real multi-select group (size > 1) intact, still moves the cursor', () => {
      treeState.selected.set(new Set(['a', 'b']));
      treeState.hoverCursor('c');
      expect(get(treeState.selected)).toEqual(new Set(['a', 'b']));
      expect(get(treeState.lastSelected)).toBe('c');
    });

    it('does not move the shift-range anchor', () => {
      treeState.select('a', ['a', 'b'], { shift: false, meta: false });
      treeState.hoverCursor('b');
      expect(get(treeState.selectAnchor)).toBe('a');
    });

    it('keeps the committed anchor after hovering away (create targets the CLICKED node)', () => {
      // click a node, then drift the mouse toward the toolbar (hovering intermediate rows).
      // create reads selectAnchor, which must hold the clicked node — not the hovered one.
      treeState.select('b', ['a', 'b', 'c', 'd'], { shift: false, meta: false });
      treeState.hoverCursor('d');                    // cursor drifts on hover...
      expect(get(treeState.lastSelected)).toBe('d');
      expect(get(treeState.selectAnchor)).toBe('b'); // ...but the committed anchor holds
    });

    it('is a no-op while renaming or creating', () => {
      treeState.startRename('a');
      treeState.hoverCursor('b');
      expect(get(treeState.lastSelected)).toBeNull();
      treeState.cancelRename();
      treeState.startCreate('leaf');
      treeState.hoverCursor('b');
      expect(get(treeState.lastSelected)).toBeNull();
    });

  });

  describe('moveCursor() (keyboard arrows)', () => {

    it('plain move single-selects and commits a fresh anchor', () => {
      treeState.selected.set(new Set(['a', 'b']));
      treeState.moveCursor('c', false);
      expect(get(treeState.selected)).toEqual(new Set(['c']));
      expect(get(treeState.selectAnchor)).toBe('c');
      expect(get(treeState.lastSelected)).toBe('c');
    });

    // the "two highlighted cells" repro, state half: hover a row, then plain-arrow
    // away -> the selection is EXACTLY the arrowed-to cell. (the visual half is
    // CSS: no `.tree-cell:hover` cell-highlight may exist, else the stale hovered
    // row paints a second cell -- see KnowtreeNode.svelte.)
    it('hover then plain-arrow leaves a single cursor at the arrowed-to cell', () => {
      treeState.hoverCursor('a');
      treeState.moveCursor('b', false);
      expect(get(treeState.selected)).toEqual(new Set(['b']));
      expect(get(treeState.lastSelected)).toBe('b');
    });

    it('extend keeps the group + the cell being left + the cell moved to', () => {
      treeState.select('b', ['a', 'b', 'c'], { shift: false, meta: false });
      treeState.moveCursor('c', true);
      expect(get(treeState.selected)).toEqual(new Set(['b', 'c']));
      expect(get(treeState.selectAnchor)).toBe('b');   // extend keeps the anchor
      expect(get(treeState.lastSelected)).toBe('c');
    });

  });

  describe('cursor helpers', () => {

    it('cursorTo() clears the group and commits cursor + anchor (open path)', () => {
      treeState.selected.set(new Set(['a', 'b']));
      treeState.cursorTo('c');
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.lastSelected)).toBe('c');
      expect(get(treeState.selectAnchor)).toBe('c');
    });

    it('selectOnly() carries selection to a (renamed) cell without touching the anchor', () => {
      treeState.select('a', ['a', 'b'], { shift: false, meta: false });
      treeState.selectOnly('b');
      expect(get(treeState.selected)).toEqual(new Set(['b']));
      expect(get(treeState.lastSelected)).toBe('b');
      expect(get(treeState.selectAnchor)).toBe('a');
    });

    it('clearSelection() clears the group but keeps the cursor', () => {
      treeState.select('a', ['a', 'b'], { shift: false, meta: false });
      treeState.clearSelection();
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.lastSelected)).toBe('a');
    });

  });

  describe('collapse', () => {

    it('toggleCollapse() flips membership with a fresh Set identity', () => {
      const before: Set<string> = get(treeState.collapsed);
      treeState.toggleCollapse('a');
      const after: Set<string> = get(treeState.collapsed);
      expect(after.has('a')).toBe(true);
      expect(after).not.toBe(before);   // reactivity: new identity per toggle
      treeState.toggleCollapse('a');
      expect(get(treeState.collapsed).has('a')).toBe(false);
    });

    it('expandAll() empties the collapsed set', () => {
      treeState.collapsed.set(new Set(['a', 'b']));
      treeState.expandAll();
      expect(get(treeState.collapsed).size).toBe(0);
    });

  });

  describe('drag', () => {

    it('beginDrag() on an unselected node collapses the group to that node', () => {
      treeState.selected.set(new Set(['a', 'b']));
      const items: string[] = treeState.beginDrag('c');
      expect(items).toEqual(['c']);
      expect(get(treeState.selected)).toEqual(new Set(['c']));
      expect(get(treeState.draggedNode)).toBe('c');
    });

    it('beginDrag() on a selected node drags the whole group', () => {
      treeState.selected.set(new Set(['a', 'b']));
      const items: string[] = treeState.beginDrag('a');
      expect(new Set(items)).toEqual(new Set(['a', 'b']));
      expect(get(treeState.draggedNode)).toBe('a');
    });

    it('beginDrag() with no selection drags just the node', () => {
      const items: string[] = treeState.beginDrag('a');
      expect(items).toEqual(['a']);
      expect(get(treeState.selected)).toEqual(new Set(['a']));
    });

    it('setDrop()/clearDrop()/resetDrag() manage the drop indicator', () => {
      treeState.beginDrag('a');
      treeState.setDrop('b', 'inside');
      expect(get(treeState.dropTarget)).toBe('b');
      expect(get(treeState.dropPosition)).toBe('inside');
      treeState.clearDrop();
      expect(get(treeState.dropTarget)).toBeNull();
      expect(get(treeState.dropPosition)).toBeNull();
      treeState.setDrop('b', 'after');
      treeState.resetDrag();
      expect(get(treeState.draggedNode)).toBeNull();
      expect(get(treeState.dropTarget)).toBeNull();
      expect(get(treeState.dropPosition)).toBeNull();
    });

  });

  describe('rename', () => {

    it('startRename() seeds the input with the current name', () => {
      treeState.startRename('alpha');
      expect(get(treeState.renameTarget)).toBe('alpha');
      expect(get(treeState.renameValue)).toBe('alpha');
    });

    it('cancelRename() clears without effect', () => {
      treeState.startRename('alpha');
      treeState.cancelRename();
      expect(get(treeState.renameTarget)).toBeNull();
      expect(get(treeState.renameValue)).toBe('');
    });

    it('takeRename() returns the trimmed commit and clears', () => {
      treeState.startRename('alpha');
      treeState.renameValue.set('  beta  ');
      expect(treeState.takeRename()).toEqual({ oldName: 'alpha', newName: 'beta' });
      expect(get(treeState.renameTarget)).toBeNull();
      expect(get(treeState.renameValue)).toBe('');
    });

    it('startRename() can reopen with an attempted name ("pick another name")', () => {
      treeState.startRename('alpha', 'beta');
      expect(get(treeState.renameTarget)).toBe('alpha');
      expect(get(treeState.renameValue)).toBe('beta');
    });

    it('takeRename() returns null (but still clears) on empty or unchanged input', () => {
      treeState.startRename('alpha');
      treeState.renameValue.set('   ');
      expect(treeState.takeRename()).toBeNull();
      treeState.startRename('alpha');
      expect(treeState.takeRename()).toBeNull();   // unchanged name
      expect(treeState.takeRename()).toBeNull();   // no rename in progress
    });

  });

  describe('create', () => {

    it('startCreate() records mode + explicit target; takeCreate() consumes them', () => {
      treeState.startCreate('branch', 'alpha');
      expect(get(treeState.createMode)).toBe('branch');
      expect(get(treeState.createTarget)).toBe('alpha');
      expect(treeState.takeCreate()).toEqual({ mode: 'branch', target: 'alpha', value: '' });
      expect(get(treeState.createMode)).toBeNull();
      expect(get(treeState.createTarget)).toBeNull();
    });

    it('startCreate() without a target leaves target null (toolbar adds)', () => {
      treeState.startCreate('leaf');
      expect(treeState.takeCreate()).toEqual({ mode: 'leaf', target: null, value: '' });
    });

    it('the typed name lives in the store; takeCreate() hands it over and clears it', () => {
      treeState.startCreate('leaf', 'alpha');
      treeState.createValue.set('New Note');
      expect(treeState.takeCreate()).toEqual({ mode: 'leaf', target: 'alpha', value: 'New Note' });
      expect(get(treeState.createValue)).toBe('');
    });

    it('startCreate() can reopen prefilled with an attempted name ("pick another name")', () => {
      treeState.startCreate('leaf', 'alpha', 'dup');
      expect(get(treeState.createValue)).toBe('dup');
    });

    it('a fresh startCreate() drops a stale typed name', () => {
      treeState.startCreate('leaf', 'alpha');
      treeState.createValue.set('stale');
      treeState.startCreate('branch');
      expect(get(treeState.createValue)).toBe('');
    });

    it('takeCreate() returns null when no create is in progress; cancelCreate() clears', () => {
      expect(treeState.takeCreate()).toBeNull();
      treeState.startCreate('leaf', 'alpha');
      treeState.createValue.set('half-typed');
      treeState.cancelCreate();
      expect(get(treeState.createMode)).toBeNull();
      expect(get(treeState.createTarget)).toBeNull();
      expect(get(treeState.createValue)).toBe('');
    });

  });

  describe('name hints (shared with the file tree)', () => {

    it('carries the shared hint state, so the knowtree shows the same pills', () => {
      treeState.flashNameHint('taken');
      expect(get(treeState.nameHint)).toBe('taken');
      expect(get(treeState.refusedHint)).toBeNull();
    });

  });

  describe('context menu + hover suppression', () => {

    it('openCtxMenu()/closeCtxMenu() manage visibility', () => {
      treeState.openCtxMenu('alpha', 10, 20);
      expect(get(treeState.ctxMenu)).toEqual({ visible: true, x: 10, y: 20, nodeName: 'alpha' });
      treeState.closeCtxMenu();
      expect(get(treeState.ctxMenu).visible).toBe(false);
    });

    it('hoverSuppressed while dragging or with the menu open', () => {
      expect(get(treeState.hoverSuppressed)).toBe(false);
      treeState.beginDrag('a');
      expect(get(treeState.hoverSuppressed)).toBe(true);
      treeState.resetDrag();
      expect(get(treeState.hoverSuppressed)).toBe(false);
      treeState.openCtxMenu('a', 0, 0);
      expect(get(treeState.hoverSuppressed)).toBe(true);
      treeState.closeCtxMenu();
      expect(get(treeState.hoverSuppressed)).toBe(false);
    });

    it('starting a drag or opening the menu hides the link hover', () => {
      treeState.beginDrag('a');
      expect(hideHover).toHaveBeenCalledTimes(1);
      treeState.resetDrag();
      treeState.openCtxMenu('a', 0, 0);
      expect(hideHover).toHaveBeenCalledTimes(2);
    });

    it('ending a drag or closing the menu leaves the link hover alone', () => {
      treeState.resetDrag();
      treeState.closeCtxMenu();
      treeState.hoverCursor('a');
      expect(hideHover).not.toHaveBeenCalled();
    });

  });

});

// resolveCreateTarget

describe('resolveCreateTarget', () => {

  // known nodes in the tree; anything else is stale (deleted mid-session, or an
  // active file that isn't in the tree).
  const isKnown = (n: string): boolean => new Set(['alpha', 'beta', 'i.root']).has(n);

  it('prefers an explicit ctx-menu target', () => {
    expect(resolveCreateTarget('alpha', 'beta', 'i.root', isKnown)).toBe('alpha');
  });

  it('falls back to selectAnchor when no explicit target', () => {
    expect(resolveCreateTarget(null, 'beta', 'i.root', isKnown)).toBe('beta');
  });

  it('falls back to the active file when no target or anchor', () => {
    expect(resolveCreateTarget(null, null, 'i.root', isKnown)).toBe('i.root');
  });

  it('returns null (root-level) when everything is empty', () => {
    expect(resolveCreateTarget(null, null, null, isKnown)).toBeNull();
  });

  it('falls back to root when the target is a MISSING (deleted / not in the tree)', () => {
    // the "can't add nodes after lots of add/rm" bug: a stale selectAnchor points at a
    // node that no longer exists, so the create input would target a row that never
    // renders. Resolving to null makes it a root-level create instead.
    expect(resolveCreateTarget(null, 'deleted-node', null, isKnown)).toBeNull();
    expect(resolveCreateTarget('gone', 'beta', null, isKnown)).toBeNull(); // stale ctx target too
    expect(resolveCreateTarget(null, null, 'not-in-tree.md', isKnown)).toBeNull();
  });

});
