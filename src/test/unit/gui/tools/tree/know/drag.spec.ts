import { describe, it, expect, vi, afterEach } from 'vitest';
import { writable } from 'svelte/store';
import { NOT_MOVED_HINT } from '$lib/gui/interact/name-conflict';
import { createDragDropIndicator } from '$lib/gui/state';
import { calcDropPosition, prepareDrag, performDrop, rowAt, rootCellAt, createKnowtreeDrag, type DropPosition } from '$lib/gui/tools/tree/know/drag';

// calcDropPosition

describe('calcDropPosition', () => {

  const rect = { top: 100, height: 40 } as DOMRect;

  it('returns "before" in top 25%', () => {
    expect(calcDropPosition(102, rect)).toBe('before'); // y=2, h=40 → 5%
    expect(calcDropPosition(109, rect)).toBe('before'); // y=9 → 22.5%
  });

  it('returns "inside" in middle 50%', () => {
    expect(calcDropPosition(115, rect)).toBe('inside'); // y=15 → 37.5%
    expect(calcDropPosition(125, rect)).toBe('inside'); // y=25 → 62.5%
  });

  it('returns "after" in bottom 25%', () => {
    expect(calcDropPosition(132, rect)).toBe('after'); // y=32 → 80%
    expect(calcDropPosition(139, rect)).toBe('after'); // y=39 → 97.5%
  });

  it('handles boundary exactly at 25%', () => {
    // y = h * 0.25 = 10 → not < 10, so "inside"
    expect(calcDropPosition(110, rect)).toBe('inside');
  });

  it('handles boundary exactly at 75%', () => {
    // y = h * 0.75 = 30 → not > 30, so "inside"
    expect(calcDropPosition(130, rect)).toBe('inside');
  });

});

// prepareDrag

describe('prepareDrag', () => {

  it('selects the dragged node if nothing selected', () => {
    const result = prepareDrag('alpha', new Set());
    expect(result.draggedNode).toBe('alpha');
    expect(result.selected).toEqual(new Set(['alpha']));
  });

  it('selects the dragged node if it was not in selection', () => {
    const result = prepareDrag('beta', new Set(['alpha', 'gamma']));
    expect(result.draggedNode).toBe('beta');
    expect(result.selected).toEqual(new Set(['beta']));
  });

  it('preserves selection if dragged node is already selected', () => {
    const sel = new Set(['alpha', 'beta', 'gamma']);
    const result = prepareDrag('beta', sel);
    expect(result.draggedNode).toBe('beta');
    expect(result.selected).toBe(sel); // same reference
  });

});

// performDrop

describe('performDrop', () => {

  function ctxOf(graft: ReturnType<typeof vi.fn>): Parameters<typeof performDrop>[0] {
    return { graft } as unknown as Parameters<typeof performDrop>[0];
  }

  it('grafts before as before_sibling', async () => {
    const graft = vi.fn().mockResolvedValue({});
    await performDrop(ctxOf(graft), ['alpha'], 'beta', 'before');
    expect(graft).toHaveBeenCalledWith('alpha', 'beta', { at: 'before_sibling' });
  });

  it('grafts after as after_sibling', async () => {
    const graft = vi.fn().mockResolvedValue({});
    await performDrop(ctxOf(graft), ['alpha'], 'beta', 'after');
    expect(graft).toHaveBeenCalledWith('alpha', 'beta', { at: 'after_sibling' });
  });

  it('grafts inside as last_child', async () => {
    const graft = vi.fn().mockResolvedValue({});
    await performDrop(ctxOf(graft), ['alpha'], 'beta', 'inside');
    expect(graft).toHaveBeenCalledWith('alpha', 'beta', { at: 'last_child' });
  });

  it('grafts each item, in order', async () => {
    const graft = vi.fn().mockResolvedValue({});
    await performDrop(ctxOf(graft), ['alpha', 'gamma'], 'beta', 'inside');
    expect(graft.mock.calls.map((call: unknown[]) => call[0])).toEqual(['alpha', 'gamma']);
  });

  // the drop handler is the boundary that shows the failure, so performDrop only propagates
  it('a refused graft REJECTS and stops: later items are left alone', async () => {
    const graft = vi.fn().mockRejectedValue(new Error('the index is refused'));
    await expect(performDrop(ctxOf(graft), ['alpha', 'gamma'], 'beta', 'after')).rejects.toThrow('refused');
    expect(graft).toHaveBeenCalledTimes(1);
  });

});

// rowAt (DOM hit-test)

describe('rowAt', () => {

  const realEFP = document.elementFromPoint;
  afterEach(() => { document.elementFromPoint = realEFP; });

  // install a fake elementFromPoint whose closest('.tree-cell') yields a cell
  // carrying `name` (or no cell / no name, to drive the null branches).
  function stubPoint(opts: { cell: boolean; name: string | null }) {
    const cell = opts.cell ? {
      getAttribute: (a: string): string | null => (a === 'data-node-name' ? opts.name : null),
      getBoundingClientRect: (): DOMRect => ({ top: 0, left: 0, height: 20, width: 100, bottom: 20, right: 100, x: 0, y: 0, toJSON: () => ({}) }),
    } : null;
    document.elementFromPoint = vi.fn(() => ({ closest: (s: string) => (s === '.tree-cell' ? cell : null) } as unknown as Element));
  }

  it('resolves the row name + rect under the point', () => {
    stubPoint({ cell: true, name: 'alpha' });
    const row = rowAt(10, 10);
    expect(row?.name).toBe('alpha');
    expect(row?.rect.height).toBe(20);
  });

  it('returns null when no .tree-cell is under the point', () => {
    stubPoint({ cell: false, name: null });
    expect(rowAt(10, 10)).toBeNull();
  });

  it('returns null when the cell has no data-node-name', () => {
    stubPoint({ cell: true, name: null });
    expect(rowAt(10, 10)).toBeNull();
  });

  it('returns null when nothing is under the point', () => {
    document.elementFromPoint = vi.fn(() => null);
    expect(rowAt(10, 10)).toBeNull();
  });

});

// rootCellAt (DOM hit-test): the root is the toolbar's root cell, not a tree row

describe('rootCellAt', () => {

  const realEFP = document.elementFromPoint;
  afterEach(() => { document.elementFromPoint = realEFP; });

  it('resolves the rect of the root cell under the point', () => {
    const cell = { getBoundingClientRect: (): DOMRect => ({ top: 0, left: 0, height: 30, width: 100, bottom: 30, right: 100, x: 0, y: 0, toJSON: () => ({}) }) };
    document.elementFromPoint = vi.fn(() => ({ closest: (s: string) => (s === '.root-cell' ? cell : null) } as unknown as Element));
    expect(rootCellAt(10, 10)?.height).toBe(30);
  });

  it('returns null when no root cell is under the point', () => {
    document.elementFromPoint = vi.fn(() => ({ closest: () => null } as unknown as Element));
    expect(rootCellAt(10, 10)).toBeNull();
  });

  it('returns null when nothing is under the point', () => {
    document.elementFromPoint = vi.fn(() => null);
    expect(rootCellAt(10, 10)).toBeNull();
  });

});

// createKnowtreeDrag (zone wiring)

describe('createKnowtreeDrag', () => {

  const realEFP = document.elementFromPoint;
  const fail = vi.fn();
  afterEach(() => { document.elementFromPoint = realEFP; vi.restoreAllMocks(); fail.mockReset(); });

  function cellUnderPoint(name: string): void {
    const cell = {
      getAttribute: (a: string): string | null => (a === 'data-node-name' ? name : null),
      getBoundingClientRect: (): DOMRect => ({ top: 0, left: 0, height: 20, width: 100, bottom: 20, right: 100, x: 0, y: 0, toJSON: () => ({}) }),
    };
    document.elementFromPoint = vi.fn(() => ({ closest: () => cell } as unknown as Element));
  }
  function noCell(): void { document.elementFromPoint = vi.fn(() => null); }

  function makeState(init: { dragged?: string | null; sel?: string[]; pos?: DropPosition | null }) {
    return {
      draggedNode: writable<string | null>(init.dragged ?? null),
      dropPosition: writable<DropPosition | null>(init.pos ?? null),
      selected: writable<Set<string>>(new Set(init.sel ?? [])),
      beginDrag: vi.fn((n: string) => [n]),
      resetDrag: vi.fn(),
      clearDrop: vi.fn(),
      setDrop: vi.fn(),
      clearSelection: vi.fn(),
      flashRefusedHint: vi.fn(),
    };
  }
  // the command performDrop grafts with; graft resolves (ok) or rejects (fail)
  function ctxWith(graft: ReturnType<typeof vi.fn>) {
    return { graft };
  }

  describe('a move the tree cannot hold', () => {

    const TREE = {
      root: 'i.root',
      nodes: [
        { name: 'i.root', children: ['i.read'], ancestors: [] },
        { name: 'i.read', children: ['i.deep'], ancestors: ['i.root'] },
        { name: 'i.deep', children: [], ancestors: ['i.root', 'i.read'] },
      ],
    };

    async function dropOn(name: string, dragged: string, pos: DropPosition): Promise<ReturnType<typeof makeState> & { write: ReturnType<typeof vi.fn> }> {
      cellUnderPoint(name);
      const st = makeState({ dragged, pos });
      const write = vi.fn().mockResolvedValue(undefined);
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => TREE as any, cmd: ctxWith(write) as any }).drop(5, 5);
      return { ...st, write };
    }

    it('refuses a branch dropped inside its own descendant, with a pill at the row', async () => {
      const st = await dropOn('i.deep', 'i.read', 'inside');
      expect(st.write).not.toHaveBeenCalled();
      expect(st.flashRefusedHint).toHaveBeenCalledWith(NOT_MOVED_HINT, expect.objectContaining({ top: 0, left: 0 }));
      expect(st.resetDrag).toHaveBeenCalled();
    });

    it('refuses a branch dropped beside its own descendant', async () => {
      const st = await dropOn('i.deep', 'i.read', 'after');
      expect(st.write).not.toHaveBeenCalled();
      expect(st.flashRefusedHint).toHaveBeenCalled();
    });

    it('refuses moving the root', async () => {
      const st = await dropOn('i.read', 'i.root', 'inside');
      expect(st.write).not.toHaveBeenCalled();
      expect(st.flashRefusedHint).toHaveBeenCalled();
    });

    it('lets a descendant move up past its ancestor', async () => {
      const st = await dropOn('i.read', 'i.deep', 'before');
      expect(st.flashRefusedHint).not.toHaveBeenCalled();
    });

  });

  // the root sits in the toolbar as a root cell, not a tree row; a drop there lands inside it
  describe('the root cell', () => {

    const TREE = {
      root: 'i.root',
      nodes: [
        { name: 'i.root', children: ['i.read'], ancestors: [] },
        { name: 'i.read', children: ['i.deep'], ancestors: ['i.root'] },
        { name: 'i.deep', children: [], ancestors: ['i.root', 'i.read'] },
      ],
    };

    function rootCellUnderPoint(): void {
      const cell = { getBoundingClientRect: (): DOMRect => ({ top: 0, left: 0, height: 20, width: 100, bottom: 20, right: 100, x: 0, y: 0, toJSON: () => ({}) }) };
      document.elementFromPoint = vi.fn(() => ({ closest: (s: string) => (s === '.root-cell' ? cell : null) } as unknown as Element));
    }

    it('a drag over it marks a drop inside the root', () => {
      rootCellUnderPoint();
      const st = makeState({ dragged: 'i.deep' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => TREE as any, cmd: ctxWith(vi.fn()) as any }).over(5, 10);
      expect(st.setDrop).toHaveBeenCalledWith('i.root', 'inside');
    });

    it('EDGE: its top edge still marks a drop inside, as the root has no siblings', () => {
      rootCellUnderPoint();
      const st = makeState({ dragged: 'i.deep' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => TREE as any, cmd: ctxWith(vi.fn()) as any }).over(5, 1);
      expect(st.setDrop).toHaveBeenCalledWith('i.root', 'inside');
    });

    it('a drop on it grafts the item as the root\'s last child', async () => {
      rootCellUnderPoint();
      const st = makeState({ dragged: 'i.deep', pos: 'inside' });
      const graft = vi.fn().mockResolvedValue(undefined);
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => TREE as any, cmd: ctxWith(graft) as any }).drop(5, 10);
      expect(graft).toHaveBeenCalledWith('i.deep', 'i.root', { at: 'last_child' });
      expect(fail).not.toHaveBeenCalled();
    });

    it('FAIL: the root dropped on its own cell is refused, with a pill', async () => {
      rootCellUnderPoint();
      const st = makeState({ dragged: 'i.root', pos: 'inside' });
      const graft = vi.fn().mockResolvedValue(undefined);
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => TREE as any, cmd: ctxWith(graft) as any }).drop(5, 10);
      expect(graft).not.toHaveBeenCalled();
      expect(st.flashRefusedHint).toHaveBeenCalled();
    });

    it('FAIL: with no tree loaded it takes no drop', () => {
      rootCellUnderPoint();
      const st = makeState({ dragged: 'i.deep' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => null, cmd: ctxWith(vi.fn()) as any }).over(5, 10);
      expect(st.setDrop).not.toHaveBeenCalled();
      expect(st.clearDrop).toHaveBeenCalled();
    });

  });

  // the tree is read back from the vault after a move, so a failure has no model to roll
  // back: the user is told which item failed, and the items before it stay moved
  describe('a failed drop', () => {

    it('tells the user, with the original error, and flashes nothing', async () => {
      cellUnderPoint('beta');
      const st = makeState({ dragged: 'alpha', pos: 'after' });
      const error: Error = new Error('EACCES');
      const write = vi.fn().mockRejectedValue(error);
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ctxWith(write) as any }).drop(5, 5);
      expect(fail).toHaveBeenCalledWith('Could not move "alpha"', error);
      expect(st.flashRefusedHint).not.toHaveBeenCalled();
      expect(st.clearSelection).toHaveBeenCalled();
      expect(st.resetDrag).toHaveBeenCalled();
    });

    it('EDGE: a multi-item drop names the item that failed and stops there', async () => {
      cellUnderPoint('beta');
      const st = makeState({ dragged: 'alpha', sel: ['alpha', 'gamma', 'delta'], pos: 'inside' });
      const error: Error = new Error('no bullet');
      const write = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(error);
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ctxWith(write) as any }).drop(5, 5);
      expect(write.mock.calls.map((call: unknown[]) => call[0])).toEqual(['alpha', 'gamma']);
      expect(fail).toHaveBeenCalledTimes(1);
      expect(fail).toHaveBeenCalledWith('Could not move "gamma"', error);
    });

    it('a working drop tells the user nothing', async () => {
      cellUnderPoint('beta');
      const st = makeState({ dragged: 'alpha', sel: ['alpha', 'gamma'], pos: 'inside' });
      const write = vi.fn().mockResolvedValue({});
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ctxWith(write) as any }).drop(5, 5);
      expect(write.mock.calls.map((call: unknown[]) => call[0])).toEqual(['alpha', 'gamma']);
      expect(fail).not.toHaveBeenCalled();
    });

  });

  describe('over()', () => {

    it('sets the drop indicator on a valid foreign row', () => {
      cellUnderPoint('beta');
      const st = makeState({ dragged: 'alpha' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ({} as any) }).over(5, 5);
      expect(st.setDrop).toHaveBeenCalledWith('beta', expect.any(String));
      expect(st.clearDrop).not.toHaveBeenCalled();
    });

    it('clears the indicator when hovering the dragged row itself', () => {
      cellUnderPoint('alpha');
      const st = makeState({ dragged: 'alpha' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ({} as any) }).over(5, 5);
      expect(st.clearDrop).toHaveBeenCalled();
      expect(st.setDrop).not.toHaveBeenCalled();
    });

    it('clears the indicator when hovering an already-selected row', () => {
      cellUnderPoint('beta');
      const st = makeState({ dragged: 'alpha', sel: ['beta'] });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ({} as any) }).over(5, 5);
      expect(st.clearDrop).toHaveBeenCalled();
    });

    it('clears the indicator when no row is under the pointer', () => {
      noCell();
      const st = makeState({ dragged: 'alpha' });
      createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ({} as any) }).over(5, 5);
      expect(st.clearDrop).toHaveBeenCalled();
    });

  });

  describe('drop()', () => {

    it('performs the drop, then clears selection + resets drag', async () => {
      cellUnderPoint('beta');
      const write = vi.fn().mockResolvedValue(undefined);
      const ctx = ctxWith(write);
      const st = makeState({ dragged: 'alpha', pos: 'after' });
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ctx as any }).drop(5, 5);
      expect(write).toHaveBeenCalled();           // performDrop ran
      expect(st.clearSelection).toHaveBeenCalled();
      expect(st.resetDrag).toHaveBeenCalled();
    });

    it('guards: no drop + resetDrag when no row is under the pointer', async () => {
      noCell();
      const write = vi.fn();
      const ctx = ctxWith(write);
      const st = makeState({ dragged: 'alpha', pos: 'after' });
      await createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => ({} as any), cmd: ctx as any }).drop(5, 5);
      expect(write).not.toHaveBeenCalled();
      expect(st.clearSelection).not.toHaveBeenCalled();
      expect(st.resetDrag).toHaveBeenCalled();
    });

  });

  it('leave() clears the drop indicator', () => {
    const st = makeState({});
    createKnowtreeDrag({ fail, indicator: createDragDropIndicator(), zoneId: 'z', treeState: st as any, getTree: () => null, cmd: ({} as any) }).leave();
    expect(st.clearDrop).toHaveBeenCalled();
  });

});
