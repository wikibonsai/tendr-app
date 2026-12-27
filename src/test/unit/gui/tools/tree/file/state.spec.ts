import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { createFileTreeState, type FileTreeState } from '$lib/gui/tools/tree/file/state';

/**
 * per-instance FileTree UI state: the focus cursor, the context menu, and the
 * multi-select group each belong to one tree pane; these specs pin those
 * per-pane semantics
 */
describe('file tree state', () => {

  let treeState: FileTreeState;

  beforeEach(() => {
    treeState = createFileTreeState();
  });

  describe('init', () => {

    it('starts with a blank folder cursor, hidden menu, empty selection', () => {
      const f = get(treeState.focusNode);
      expect(f.path).toBe('');
      expect(f.type).toBe('folder');
      expect(f.isCreatingNewNode).toBe(false);
      expect(f.isRenamingNode).toBe(false);
      expect(f.isMovingNode).toBe(false);
      expect(f.isDeletingNode).toBe(false);
      expect(get(treeState.contextMenu).visible).toBe(false);
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.selectAnchor)).toBeNull();
      expect(get(treeState.dragOverPath)).toBeNull();
    });

    it('instances are isolated (per-pane, not shared)', () => {
      const other: FileTreeState = createFileTreeState();
      treeState.cursorTo({ path: '/a', name: 'a', type: 'file' });
      expect(get(other.focusNode).path).toBe('');
    });

  });

  describe('cursorTo()', () => {

    it('moves the cursor, preserving mode flags', () => {
      treeState.focusNode.update((f) => ({ ...f, isMovingNode: true }));
      treeState.cursorTo({ path: '/v/x.md', name: 'x.md', type: 'file' });
      const f = get(treeState.focusNode);
      expect(f.path).toBe('/v/x.md');
      expect(f.name).toBe('x.md');
      expect(f.type).toBe('file');
      expect(f.isMovingNode).toBe(true);
    });

  });

  describe('hoverCursor()', () => {

    it('moves the cursor when idle', () => {
      treeState.hoverCursor({ path: '/v/x.md', name: 'x.md', type: 'file' });
      expect(get(treeState.focusNode).path).toBe('/v/x.md');
    });

    it('is a no-op while renaming / creating / moving', () => {
      treeState.focusNode.update((f) => ({ ...f, isRenamingNode: true }));
      treeState.hoverCursor({ path: '/v/x.md', name: 'x.md', type: 'file' });
      expect(get(treeState.focusNode).path).toBe('');
      treeState.focusNode.update((f) => ({ ...f, isRenamingNode: false, isCreatingNewNode: true }));
      treeState.hoverCursor({ path: '/v/x.md', name: 'x.md', type: 'file' });
      expect(get(treeState.focusNode).path).toBe('');
      treeState.focusNode.update((f) => ({ ...f, isCreatingNewNode: false, isMovingNode: true }));
      treeState.hoverCursor({ path: '/v/x.md', name: 'x.md', type: 'file' });
      expect(get(treeState.focusNode).path).toBe('');
    });

    it('is a no-op on the already-focused path', () => {
      treeState.cursorTo({ path: '/v/x.md', name: 'x.md', type: 'file' });
      treeState.hoverCursor({ path: '/v/x.md', name: 'renamed-elsewhere.md', type: 'file' });
      expect(get(treeState.focusNode).name).toBe('x.md');
    });

    // the root-selection fix (FileTree.selectRoot) hangs on this: the selected
    // anchor — what rootSelected reads — must survive hovering other rows, so a
    // clicked root stays selected until a click commits a new anchor (mirrors Knowtree).
    it('does NOT move the selected anchor (hover ≠ selection)', () => {
      treeState.selectAnchor.set('/v');                                  // root is the clicked selection
      treeState.hoverCursor({ path: '/v/x.md', name: 'x.md', type: 'file' });
      expect(get(treeState.focusNode).path).toBe('/v/x.md');             // cursor moved
      expect(get(treeState.selectAnchor)).toBe('/v');                    // anchor held → root stays selected
    });

  });

  describe('resetFocus()', () => {

    it('blanks the cursor and all mode flags', () => {
      treeState.cursorTo({ path: '/v/x.md', name: 'x.md', type: 'file' });
      treeState.focusNode.update((f) => ({ ...f, isRenamingNode: true }));
      treeState.resetFocus();
      const f = get(treeState.focusNode);
      expect(f.path).toBe('');
      expect(f.isRenamingNode).toBe(false);
    });

    it('applies overrides (e.g. keep the renamed cell as the cursor)', () => {
      treeState.resetFocus({ type: 'file', path: '/v/new.md', name: 'new.md' });
      const f = get(treeState.focusNode);
      expect(f.path).toBe('/v/new.md');
      expect(f.type).toBe('file');
      expect(f.isRenamingNode).toBe(false);
    });

  });

  describe('select()', () => {

    const visible: string[] = ['/v/a.md', '/v/b.md', '/v/c.md'];

    it('plain: single-selects and commits the anchor', () => {
      treeState.select('/v/b.md', visible, { shift: false, meta: false });
      expect(get(treeState.selected)).toEqual(new Set(['/v/b.md']));
      expect(get(treeState.selectAnchor)).toBe('/v/b.md');
    });

    it('meta: toggles membership', () => {
      treeState.select('/v/a.md', visible, { shift: false, meta: false });
      treeState.select('/v/c.md', visible, { shift: false, meta: true });
      expect(get(treeState.selected)).toEqual(new Set(['/v/a.md', '/v/c.md']));
    });

    it('shift: ranges from the anchor', () => {
      treeState.select('/v/a.md', visible, { shift: false, meta: false });
      treeState.select('/v/c.md', visible, { shift: true, meta: false });
      expect(get(treeState.selected)).toEqual(new Set(visible));
    });

    it('shift with no prior selection seeds the range from the fallback anchor (active file)', () => {
      treeState.select('/v/c.md', visible, { shift: true, meta: false }, '/v/a.md');
      expect(get(treeState.selected)).toEqual(new Set(visible));
    });

    it('clearSelection() drops both the group and the anchor', () => {
      treeState.select('/v/a.md', visible, { shift: false, meta: false });
      treeState.clearSelection();
      expect(get(treeState.selected).size).toBe(0);
      expect(get(treeState.selectAnchor)).toBeNull();
    });

  });

  describe('moveCursor() (arrow keys)', () => {

    const ref = (p: string) => ({ path: p, name: p.split('/').pop() ?? p, type: 'file' as const });

    it('plain move: sets the cursor, drops the group, commits a fresh anchor', () => {
      treeState.select('/v/a.md', ['/v/a.md', '/v/b.md'], { shift: false, meta: false });
      treeState.moveCursor(ref('/v/b.md'), false);
      expect(get(treeState.focusNode).path).toBe('/v/b.md');
      expect(get(treeState.selected).size).toBe(0);          // group dropped
      expect(get(treeState.selectAnchor)).toBe('/v/b.md');   // fresh anchor
    });

    it('extend (shift) move: grows the group with the left + entered cells, keeps the anchor', () => {
      treeState.cursorTo(ref('/v/a.md'));                    // cursor at A
      treeState.selectAnchor.set('/v/a.md');                 // anchor at A
      treeState.moveCursor(ref('/v/b.md'), true);            // shift-down to B
      expect(get(treeState.selected)).toEqual(new Set(['/v/a.md', '/v/b.md']));
      expect(get(treeState.focusNode).path).toBe('/v/b.md');
      expect(get(treeState.selectAnchor)).toBe('/v/a.md');   // anchor origin kept
    });

    // the reported bug: a hover moved the cursor to A; a plain arrow to B must leave
    // exactly ONE cursor (B) -- no phantom second highlight, no group growth.
    it('after a hover, a plain arrow leaves a single cursor at the target', () => {
      treeState.hoverCursor(ref('/v/a.md'));                 // hover -> cursor A
      expect(get(treeState.focusNode).path).toBe('/v/a.md');
      treeState.moveCursor(ref('/v/b.md'), false);           // arrow -> B
      expect(get(treeState.focusNode).path).toBe('/v/b.md');
      expect(get(treeState.selected).size).toBe(0);          // no phantom selection
      expect(get(treeState.selectAnchor)).toBe('/v/b.md');
    });

  });

  describe('context menu', () => {

    it('openContextMenu() fills the menu from the node + position', () => {
      treeState.openContextMenu({ path: '/v/x.md', name: 'x.md', type: 'file' }, 12, 34);
      const m = get(treeState.contextMenu);
      expect(m.visible).toBe(true);
      expect(m.type).toBe('file');
      expect(m.nodePath).toBe('/v/x.md');
      expect(m.nodeName).toBe('x.md');
      expect(m.nodeType).toBe('file');
      expect(m.position).toEqual({ x: 12, y: 34 });
    });

    it('closeContextMenu() hides and resets the position', () => {
      treeState.openContextMenu({ path: '/v/x.md', name: 'x.md', type: 'file' }, 12, 34);
      treeState.closeContextMenu();
      const m = get(treeState.contextMenu);
      expect(m.visible).toBe(false);
      expect(m.position).toEqual({ x: 0, y: 0 });
    });

  });

});

// the name hints (flashNameHint / flashRefusedHint) are shared tree state: see taken-name.spec
