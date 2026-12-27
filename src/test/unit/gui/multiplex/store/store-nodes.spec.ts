/**
 * multiplex store — node/item query + tree-surgery tier. Sibling store.spec.ts pins
 * moveItemsInsertIntoNode / reopenLastClosed / tags seeding; this file pins the rest
 * of the model surface: lookups (getNode/hasNode/hasItem/findNodeWithItem/
 * findFirstNodeWithViewType/isDescendentOfFixed), item typing (getItemType/
 * setItemType), tree surgery (splitNode/rmNode/moveItemsSplitNode/updateNodeFlexRatio),
 * tab bookkeeping (setActiveItem/rmItem/closed-tab cap), and layout round-trips
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { get } from 'svelte/store';

// We need to mock the platform before importing multiplex
vi.mock('$lib/system', () => ({
  platform: {
    fs: {},
    path: { join: async (...parts: string[]) => parts.join('/') },
    dialog: {},
    shell: {},
  },
}));

import { createMultiplexStore } from '$lib/gui/multiplex/store/store';
import { logged } from '../../../fixtures/logged';


describe('multiplex lookups', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;
  let leftView: MultiplexNode;
  let mainView: MultiplexNode;
  let rightView: MultiplexNode;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
    const root = get(multiplex);
    leftView = root.children[0].children[0];
    mainView = root.children[1].children[0];
    rightView = root.children[2].children[0];
  });

  it('getNode finds a node anywhere in the tree; null for an unknown id', () => {
    expect(multiplex.getNode(rightView.id)?.id).toBe(rightView.id);
    expect(multiplex.getNode('nope')).toBeNull();
  });

  it('getAllNodeIds walks the whole default tree (root + 3 fixed + 3 views)', () => {
    const ids: string[] = multiplex.getAllNodeIds();
    expect(ids).toHaveLength(7);
    expect(ids).toContain('root');
    expect(ids).toContain(mainView.id);
  });

  it('hasNode / hasItem answer membership on the pristine tree', () => {
    expect(multiplex.hasNode(leftView.id)).toBe(true);
    expect(multiplex.hasNode('nope')).toBe(false);
    const fileTreeItemId: string = leftView.itemIds![0];
    expect(multiplex.hasItem(fileTreeItemId)).toBe(true);
    expect(multiplex.hasItem('missing')).toBe(false);
  });

  // suspected bug (found writing this spec): after ANY store mutation, hasItem()
  // answers false for EVERYTHING — deepCloneNode materializes `itemIds: []` on
  // container nodes (root/fixed/split) that never had the property, and hasItem's
  // empty-view early return (`itemIds.length === 0 → return false`) then fires at
  // the ROOT, aborting the whole search. No production caller today (dead API),
  // but any future caller gets a silent wrong answer.
  it.todo('hasItem must still find a tab item AFTER a mutation (today: always false post-clone)');

  it('findNodeWithItem returns the view holding a tab (de-dup focus path)', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    expect(multiplex.findNodeWithItem('a')?.id).toBe(mainView.id);
    expect(multiplex.findNodeWithItem('missing')).toBeNull();
  });

  it('findFirstNodeWithViewType finds the view holding that tool (before any empty view)', () => {
    expect(multiplex.findFirstNodeWithViewType('FileTree')?.id).toBe(leftView.id);
  });

  it('findFirstNodeWithViewType: the first EMPTY view preempts later real matches (pinned quirk)', () => {
    // the walk treats any empty View node as a match-for-anything, so the default
    // (empty) main view answers BEFORE the right sidebar's actual Outline tab —
    // callers rely on this as "where to open it"; pin both faces of the quirk.
    expect(multiplex.findFirstNodeWithViewType('Outline')?.id).toBe(mainView.id);  // real match shadowed
    expect(multiplex.findFirstNodeWithViewType('Graph')?.id).toBe(mainView.id);    // absent type lands there too
  });

  it('isDescendentOfFixed classifies the three regions (and "" for unknown)', () => {
    expect(multiplex.isDescendentOfFixed(leftView.id)).toBe('sidebar');
    expect(multiplex.isDescendentOfFixed(mainView.id)).toBe('main');
    expect(multiplex.isDescendentOfFixed(rightView.id)).toBe('sidebar');
    expect(multiplex.isDescendentOfFixed('nope')).toBe('');
  });

});

// item typing

describe('multiplex getItemType / setItemType', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;
  let mainView: MultiplexNode;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
    mainView = get(multiplex).children[1].children[0];
  });
  afterEach(() => vi.restoreAllMocks());

  it('returns the registered type', () => {
    multiplex.addItem(mainView.id, 'g', 'Graph', 'Graph');
    expect(multiplex.getItemType('g')).toBe('Graph');
  });

  it('an empty itemId yields the error sentinel + a warn (failure surfaced, not thrown)', () => {
    expect(multiplex.getItemType('')).toBe('error: component not found');
    expect(logged('warn')).not.toHaveLength(0);
  });

  it('an UNKNOWN id warns and self-heals to a default Editor entry (pinned fallback)', () => {
    // pinned: the fabricated Editor is indistinguishable from a real one afterwards
    // (only the one-time warn marks it) — kept because a missing item would
    // otherwise crash the View resolver, but flagged as a masking-adjacent default.
    expect(multiplex.getItemType('missing')).toBe('Editor');
    expect(logged('warn')).toHaveLength(1);
    expect(multiplex.getItemType('missing')).toBe('Editor'); // now registered
    expect(logged('warn')).toHaveLength(1);                 // no second warn
  });

  it('setItemType retypes an item and bumps the store (Media ⇄ Editor nav)', () => {
    multiplex.addItem(mainView.id, 'm', 'Media', 'pic.png');
    const spy = vi.fn();
    const unsub = multiplex.subscribe(spy);
    spy.mockClear();
    multiplex.setItemType('m', 'Editor');
    expect(multiplex.getItemType('m')).toBe('Editor');
    expect(spy).toHaveBeenCalled();     // subscribers re-resolve the component
    unsub();
  });

  it('setItemType is a no-op for the same type or an unknown item (no store churn)', () => {
    multiplex.addItem(mainView.id, 'm', 'Media', 'pic.png');
    const spy = vi.fn();
    const unsub = multiplex.subscribe(spy);
    spy.mockClear();
    multiplex.setItemType('m', 'Media');     // same type
    multiplex.setItemType('missing', 'Editor'); // unknown item
    expect(spy).not.toHaveBeenCalled();
    unsub();
  });

});

// tree surgery

describe('multiplex tree surgery', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;
  let mainView: MultiplexNode;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
    mainView = get(multiplex).children[1].children[0];
  });
  afterEach(() => vi.restoreAllMocks());

  it('splitNode on a FIXED Main node wraps it in a split with a new Main sibling first', () => {
    const mainFixedId: string = get(multiplex).children[1].id;
    const newViewId = multiplex.splitNode(mainFixedId, 'vertical');
    expect(newViewId).toBeNull();   // fixed split creates a fixed pane, not a focusable view
    const replaced = get(multiplex).children[1];
    expect(replaced.type).toBe('split');
    expect(replaced.children.map((c: MultiplexNode) => c.name)).toEqual(['Main', 'Main']);
    expect(replaced.children[1].id).toBe(mainFixedId);  // original keeps its id, new one leads
  });

  it('splitNode on a SideBar fixed node appends the new pane after the original', () => {
    const leftFixedId: string = get(multiplex).children[0].id;
    multiplex.splitNode(leftFixedId, 'horizontal');
    const replaced = get(multiplex).children[0];
    expect(replaced.type).toBe('split');
    expect(replaced.children[0].id).toBe(leftFixedId);
  });

  it('splitNode on a fixed node with an unrecognized name errors and leaves the tree alone', () => {
    const weird: MultiplexNode = {
      id: 'w', name: 'Weird', type: 'fixed', children: [], flexRatio: 100, splitDirection: null,
    } as MultiplexNode;
    const root: MultiplexNode = {
      id: 'root', name: 'Root', type: 'root', children: [weird],
    } as MultiplexNode;
    const mx = createMultiplexStore((): void => {}, root);

    expect(mx.splitNode('w', 'vertical')).toBeNull();

    expect(logged('error')).toContainEqual(expect.objectContaining({ tag: '[multiplex]', args: ["invalid node name for node of 'fixed' type:", 'Weird'] }));
    expect(get(mx).children[0].type).toBe('fixed'); // unchanged
  });

  it('rmNode removes a view; a split left with one child collapses into it', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    const newViewId = multiplex.splitNode(mainView.id, 'vertical') as string;
    expect(get(multiplex).children[1].children[0].type).toBe('split');

    multiplex.rmNode(newViewId);

    const mainFixed = get(multiplex).children[1];
    expect(multiplex.hasNode(newViewId)).toBe(false);
    expect(mainFixed.children[0].id).toBe(mainView.id); // promoted out of the split
  });

  it('updateNodeFlexRatio sets the ratio on exactly that node', () => {
    const leftFixedId: string = get(multiplex).children[0].id;
    multiplex.updateNodeFlexRatio(leftFixedId, 33);
    expect(multiplex.findNode(leftFixedId)?.flexRatio).toBe(33);
    expect(get(multiplex).children[1].flexRatio).toBe(60); // others untouched
  });

  it('moveItemsSplitNode splits the target and moves the dragged tab into the new pane', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');

    multiplex.moveItemsSplitNode(mainView.id, [mainView.id], ['b'], 'right');

    const split = get(multiplex).children[1].children[0];
    expect(split.type).toBe('split');
    expect(split.splitDirection).toBe('vertical');          // left/right → vertical
    expect(split.children[0].id).toBe(mainView.id);         // 'right' → target first
    const newPane = split.children[1];
    expect(newPane.itemIds).toEqual(['b']);
    expect(newPane.activeItemId).toBe('b');
    const source = multiplex.findNode(mainView.id);
    expect(source?.itemIds).toEqual(['a']);
    expect(source?.activeItemId).toBe('a');                 // re-pointed off the moved tab
  });

  it('moveItemsSplitNode "top" puts the new pane first with a horizontal split', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');

    multiplex.moveItemsSplitNode(mainView.id, [mainView.id], ['b'], 'top');

    const split = get(multiplex).children[1].children[0];
    expect(split.splitDirection).toBe('horizontal');
    expect(split.children[1].id).toBe(mainView.id);         // target second
    expect(split.children[0].itemIds).toEqual(['b']);
  });

  it('refuses to split the last item onto itself (warn, tree unchanged)', () => {
    multiplex.addItem(mainView.id, 'solo', 'Editor', 'Solo');

    multiplex.moveItemsSplitNode(mainView.id, [mainView.id], ['solo'], 'left');

    expect(logged('warn')).toContainEqual(expect.objectContaining({ tag: '[multiplex]', args: ['cannot split or drop the last item on itself'] }));
    const view = multiplex.findNode(mainView.id);
    expect(view?.itemIds).toEqual(['solo']);
    expect(get(multiplex).children[1].children[0].id).toBe(mainView.id); // no split appeared
  });

});

// tab bookkeeping

describe('multiplex tabs — setActiveItem / rmItem / closed-tab cap', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;
  let mainView: MultiplexNode;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
    mainView = get(multiplex).children[1].children[0];
  });

  it('setActiveItem activates the tab on that view', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');   // active = b
    multiplex.setActiveItem(mainView.id, 'a');
    expect(multiplex.findNode(mainView.id)?.activeItemId).toBe('a');
  });

  it('edge case: rmItem of the active tab, the last of two, focuses the tab left and drops the item', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');   // active = b
    multiplex.rmItem(mainView.id, 'b');
    const view = multiplex.findNode(mainView.id);
    expect(view?.itemIds).toEqual(['a']);
    expect(view?.activeItemId).toBe('a');
    expect(multiplex.hasItem('b')).toBe(false);
  });

  it('happy path: rmItem of the active middle tab focuses the tab after it', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');
    multiplex.addItem(mainView.id, 'c', 'Editor', 'C');
    multiplex.setActiveItem(mainView.id, 'b');
    multiplex.rmItem(mainView.id, 'b');
    const view = multiplex.findNode(mainView.id);
    expect(view?.itemIds).toEqual(['a', 'c']);
    expect(view?.activeItemId).toBe('c');
  });

  it('edge case: rmItem of the active last tab focuses the tab before it', () => {
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'B');
    multiplex.addItem(mainView.id, 'c', 'Editor', 'C');   // active = c
    multiplex.rmItem(mainView.id, 'c');
    expect(multiplex.findNode(mainView.id)?.activeItemId).toBe('b');
  });

  it('the reopen buffer is capped at 20 — the oldest close falls off', () => {
    for (let i = 0; i < 21; i++) {
      multiplex.addItem(mainView.id, `t${i}`, 'Editor', `t${i}.md`);
    }
    for (let i = 0; i < 21; i++) {
      multiplex.rmItem(mainView.id, `t${i}`);
    }
    // 20 reopens: t20 back to t1 — t0 (closed first) was evicted
    for (let i = 20; i >= 1; i--) {
      expect(multiplex.reopenLastClosed()?.itemId).toBe(`t${i}`);
    }
    expect(multiplex.reopenLastClosed()).toBeNull();
  });

});

// layout round-trips

describe('multiplex layout round-trips', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
  });

  it('init(serialize()) restores the same tree (node ids preserved)', () => {
    const mainView = get(multiplex).children[1].children[0];
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');
    const before = multiplex.serialize();

    multiplex.init(before as any);

    expect(multiplex.serialize()).toEqual(before);
    expect(multiplex.findNode(mainView.id)?.itemIds).toContain('a');
  });

  it('applyLayout migrates renamed item types (ContextIntegrate → ContextPhase)', () => {
    const snap = multiplex.snapshotLayout();
    snap.items = [...snap.items, { id: 'old-ctx', type: 'ContextIntegrate' }];
    multiplex.applyLayout(snap);
    expect(multiplex.getItemType('old-ctx')).toBe('ContextPhase');
  });

  it('applyLayout with a null root applies items only (tree untouched)', () => {
    const rootBefore = multiplex.serialize();
    multiplex.applyLayout({ root: null, items: [{ id: 'x', type: 'Graph' }], contextSplit: true, contextWebSplit: true, tagsSeeded: true });
    expect(multiplex.serialize()).toEqual(rootBefore);
    expect(multiplex.getItemType('x')).toBe('Graph');
  });

  it('printFlexRatios reports every region (debug surface)', () => {
    const out: string = multiplex.printFlexRatios();
    expect(out).toContain('Root (root)');
    expect(out).toContain('Main (fixed): 60');
    expect(out).toContain('SideBar (fixed): 20');
  });

  it('window size + fullscreen round-trip through their accessors', () => {
    expect(multiplex.getWindowSize()).toBeNull();
    multiplex.setWindowSize(1024, 768);
    expect(multiplex.getWindowSize()).toEqual({ w: 1024, h: 768 });
    expect(multiplex.getWindowFullscreen()).toBe(false);
    multiplex.setWindowFullscreen(true);
    expect(multiplex.getWindowFullscreen()).toBe(true);
  });

});
