import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import { isValidDropTarget, createFileDrag, type FileDrag } from '$lib/gui/tools/tree/file/drag';
import { createFileTreeState, type FileTreeState } from '$lib/gui/tools/tree/file/state';
import { createDragDropIndicator } from '$lib/gui/state';

/** capture the armPress options so we can drive getPayload/onEnd without a real pointer */
const armState = vi.hoisted(() => ({ opts: null as null | {
  getPayload: () => { itemId: string; nodeId: string }[];
  onEnd: () => void;
} }));
vi.mock('$lib/gui/interact/dnd/pointer-drag', () => ({
  armPress: (_event: unknown, opts: unknown) => { armState.opts = opts as typeof armState.opts; },
}));

/** where every stubbed row sits */
const ROW_RECT: DOMRect = { left: 10, top: 20, right: 110, bottom: 40, width: 100, height: 20 } as DOMRect;

/** stub document.elementFromPoint to resolve to a tree row with the given path/type, at ROW_RECT */
function stubRow(path: string | null, type = 'folder'): void {
  const rowEl = path === null ? null : {
    getAttribute: (a: string) => (a === 'data-fe-path' ? path : a === 'data-fe-type' ? type : null),
    getBoundingClientRect: (): DOMRect => ROW_RECT,
  };
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = vi.fn(() => ({
    closest: (sel: string) => (sel === '[data-fe-path]' ? rowEl : null),
  }));
}

describe('isValidDropTarget', () => {

  it('rejects dropping onto itself', () => {
    expect(isValidDropTarget('/vault/a.md', '/vault/a.md')).toBe(false);
  });

  it('rejects dropping into its own descendant', () => {
    expect(isValidDropTarget('/vault/dir', '/vault/dir/sub')).toBe(false);
  });

  it('allows an unrelated folder', () => {
    expect(isValidDropTarget('/vault/a.md', '/vault/dir')).toBe(true);
  });

  it('allows dropping a child into an unrelated sibling', () => {
    expect(isValidDropTarget('/vault/dir/a.md', '/vault/other')).toBe(true);
  });

});

describe('createFileDrag', () => {

  let treeState: FileTreeState;
  let moved: { source: string; target: string }[];
  /** where each move was dropped, in order */
  let rects: DOMRect[];
  let refused: { title: string; detail: string }[];
  let drag: FileDrag;

  beforeEach(() => {
    armState.opts = null;
    treeState = createFileTreeState();
    moved = [];
    rects = [];
    refused = [];
    drag = createFileDrag({
      zoneId: 'file-tree:test',
      treeState,
      performMove: (source, target, rect) => { moved.push({ source, target }); rects.push(rect); },
      refuse: (title: string, detail: string): void => { refused.push({ title, detail }); },
      getRootPath: () => '/vault',
      indicator: createDragDropIndicator(),
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  // arm a drag with the given selection, returning after getPayload has run.
  function armWith(paths: string[]): void {
    treeState.selected.set(new Set(paths));
    drag.armHandlePress({} as unknown as PointerEvent, paths[0]);
    armState.opts!.getPayload();
  }

  describe('armHandlePress', () => {

    it('does not arm a drag while renaming', () => {
      treeState.focusNode.update(f => ({ ...f, isRenamingNode: true }));
      drag.armHandlePress({} as unknown as PointerEvent, '/vault/a.md');
      expect(armState.opts).toBeNull();
    });

    it('selects a non-selected row alone at the drag threshold + marks it moving', () => {
      drag.armHandlePress({} as unknown as PointerEvent, '/vault/a.md');
      const payload = armState.opts!.getPayload();
      expect(get(treeState.selected)).toEqual(new Set(['/vault/a.md']));
      expect(get(treeState.focusNode).isMovingNode).toBe(true);
      expect(payload).toEqual([{ itemId: '/vault/a.md', nodeId: 'file-tree:test' }]);
    });

    it('onEnd clears the drag-over highlight + the moving flag', () => {
      drag.armHandlePress({} as unknown as PointerEvent, '/vault/a.md');
      armState.opts!.getPayload();
      treeState.dragOverPath.set('/vault/dir');
      armState.opts!.onEnd();
      expect(get(treeState.dragOverPath)).toBeNull();
      expect(get(treeState.focusNode).isMovingNode).toBe(false);
    });

  });

  describe('over', () => {

    it('highlights a valid folder target', () => {
      armWith(['/vault/a.md']);
      stubRow('/vault/dir', 'folder');
      drag.over(0, 0);
      expect(get(treeState.dragOverPath)).toBe('/vault/dir');
    });

    it('does not highlight a file (only folders accept drops)', () => {
      armWith(['/vault/a.md']);
      stubRow('/vault/b.md', 'file');
      drag.over(0, 0);
      expect(get(treeState.dragOverPath)).toBeNull();
    });

    it('does not highlight a folder that is the drag itself / its descendant', () => {
      armWith(['/vault/dir']);
      stubRow('/vault/dir/sub', 'folder');
      drag.over(0, 0);
      expect(get(treeState.dragOverPath)).toBeNull();
    });

  });

  describe('drop', () => {

    it('moves each dragged path into the target folder', () => {
      armWith(['/vault/a.md', '/vault/b.md']);
      stubRow('/vault/dir', 'folder');
      drag.drop(0, 0);
      expect(moved).toEqual([
        { source: '/vault/a.md', target: '/vault/dir' },
        { source: '/vault/b.md', target: '/vault/dir' },
      ]);
      expect(get(treeState.dragOverPath)).toBeNull();
    });

    it('skips an invalid (self/descendant) source but moves the rest', () => {
      armWith(['/vault/dir', '/vault/a.md']);
      stubRow('/vault/dir', 'folder');   // dir onto itself → skipped
      drag.drop(0, 0);
      expect(moved).toEqual([{ source: '/vault/a.md', target: '/vault/dir' }]);
    });

    it('does nothing when dropping on a file', () => {
      armWith(['/vault/a.md']);
      stubRow('/vault/b.md', 'file');
      drag.drop(0, 0);
      expect(moved).toEqual([]);
    });

    it('drops into the vault root when released on empty space (no row)', () => {
      armWith(['/vault/docs/nested.md']);
      stubRow(null);   // pointer over the container background, below the rows
      drag.drop(0, 0);
      expect(moved).toEqual([{ source: '/vault/docs/nested.md', target: '/vault' }]);
    });

    it('hands the move the dropped row\'s rect, where a refused drop shows its hint', () => {
      armWith(['/vault/a.md']);
      stubRow('/vault/dir', 'folder');
      drag.drop(0, 0);
      expect(rects).toEqual([ROW_RECT]);
    });

    it('a drop on empty space hands the move the pointer\'s point as its rect', () => {
      armWith(['/vault/docs/nested.md']);
      stubRow(null);
      drag.drop(7, 9);
      expect(rects.map((r: DOMRect): number[] => [r.left, r.top, r.width, r.height])).toEqual([[7, 9, 0, 0]]);
    });

    it('warning: a folder dropped into its own subfolder moves nothing, and a toast says why', () => {
      armWith(['/vault/dir']);
      stubRow('/vault/dir/sub', 'folder');
      drag.drop(0, 0);
      expect(moved).toEqual([]);
      expect(refused).toEqual([{ title: 'Move refused', detail: '"dir" cannot move into its own subfolder "sub"' }]);
    });

    it('warning: in a multi-drag, each source the target sits inside is refused by name, and the rest move', () => {
      armWith(['/vault/dir', '/vault/a.md']);
      stubRow('/vault/dir/sub', 'folder');
      drag.drop(0, 0);
      expect(moved).toEqual([{ source: '/vault/a.md', target: '/vault/dir/sub' }]);
      expect(refused).toEqual([{ title: 'Move refused', detail: '"dir" cannot move into its own subfolder "sub"' }]);
    });

    it('edge case: a folder released on its own row moves nothing and says nothing', () => {
      armWith(['/vault/dir']);
      stubRow('/vault/dir', 'folder');
      drag.drop(0, 0);
      expect(moved).toEqual([]);
      expect(refused).toEqual([]);
    });

  });

  describe('over (root)', () => {

    it('highlights the root when hovering empty space', () => {
      armWith(['/vault/docs/nested.md']);
      stubRow(null);
      drag.over(0, 0);
      expect(get(treeState.dragOverPath)).toBe('/vault');
    });

  });

});
