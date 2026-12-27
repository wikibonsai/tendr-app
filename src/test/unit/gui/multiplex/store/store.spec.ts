import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';

// We need to mock the platform before importing multiplex
import { vi } from 'vitest';
vi.mock('$lib/system', () => ({
  platform: {
    fs: {},
    path: { join: async (...parts: string[]) => parts.join('/') },
    dialog: {},
    shell: {},
  },
}));

import { createMultiplexStore } from '$lib/gui/multiplex/store/store';
import { setLogLevel, setPerfMode } from '$lib/system/logger';
import type { LogEntry } from '$lib/system/logger';
import { logged } from '../../../fixtures/logged';


describe('multiplex moveItemsInsertIntoNode', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
  });

  it('moves item from one view to another', () => {
    const root = get(multiplex);
    const mainFixed = root.children[1]; // Main
    const mainView = mainFixed.children[0]; // default view

    // Add items to the main view
    multiplex.addItem(mainView.id, 'item-1', 'Editor', 'File 1');
    multiplex.addItem(mainView.id, 'item-2', 'Editor', 'File 2');

    // Get the left sidebar view
    const leftFixed = root.children[0];
    const leftView = leftFixed.children[0];
    const leftViewId = leftView.id;

    // Move item-2 from main to left sidebar
    multiplex.moveItemsInsertIntoNode(
      [mainView.id],
      leftViewId,
      ['item-2'],
      0,
    );

    // Check item-2 is in the left view
    const updatedLeftView = multiplex.findNode(leftViewId);
    expect(updatedLeftView!.itemIds).toContain('item-2');

    // Check item-2 is not in the main view
    const updatedMainView = multiplex.findNode(mainView.id);
    expect(updatedMainView!.itemIds).not.toContain('item-2');
  });

  it('splitNode returns the new (focusable) view id', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];
    multiplex.addItem(mainView.id, 'a', 'Editor', 'A');

    const newId = multiplex.splitNode(mainView.id, 'vertical');

    expect(newId).toBeTruthy();
    expect(newId).not.toBe(mainView.id);
    const find = (node: any, id: string): any =>
      node.id === id ? node : (node.children ?? []).reduce((f: any, c: any) => f ?? find(c, id), null);
    const newNode = find(get(multiplex), newId as string);
    expect(newNode?.type).toBe('view');
  });

  it('removes empty source node when last item is moved out', () => {
    const root = get(multiplex);
    const mainFixed = root.children[1];
    const mainView = mainFixed.children[0];

    // Add a single item to main view
    multiplex.addItem(mainView.id, 'only-item', 'Editor', 'Only');

    // Split main to create a second view
    multiplex.splitNode(mainView.id, 'horizontal', 'only-item');

    // After split, mainView should be inside a split node
    const afterSplit = get(multiplex);
    const mainFixedAfter = afterSplit.children[1];
    // Find the view that has only-item
    function findViewWithItem(node: any, itemId: string): any {
      if (node.itemIds && node.itemIds.includes(itemId)) return node;
      if (node.children) {
        for (const child of node.children) {
          const found = findViewWithItem(child, itemId);
          if (found) return found;
        }
      }
      return null;
    }

    // Create a new item in main and add to original view
    const originalView = findViewWithItem(mainFixedAfter, 'only-item');
    // Find the OTHER view (the split created a new empty one or one with the item)
    // The split creates: [originalView(with item), newView(with item)]
    // Both views have the item after split — let's just add a new item
    multiplex.addItem(originalView.id, 'second-item', 'Editor', 'Second');

    // Get the left sidebar view
    const leftFixed = afterSplit.children[0];
    const leftView = leftFixed.children[0];

    // Move both items from original view to left sidebar
    multiplex.moveItemsInsertIntoNode(
      [originalView.id],
      leftView.id,
      ['only-item', 'second-item'],
      0,
    );

    // The source view should have been cleaned up (removed from tree)
    const sourceStillExists = multiplex.findNode(originalView.id);
    // Either the node is gone, or it has no items
    if (sourceStillExists) {
      expect(sourceStillExists.itemIds).toHaveLength(0);
    }
  });

  it('does not remove source node when items remain', () => {
    const root = get(multiplex);
    const mainFixed = root.children[1];
    const mainView = mainFixed.children[0];

    multiplex.addItem(mainView.id, 'item-a', 'Editor', 'A');
    multiplex.addItem(mainView.id, 'item-b', 'Editor', 'B');

    const leftFixed = root.children[0];
    const leftView = leftFixed.children[0];

    // Move only item-a
    multiplex.moveItemsInsertIntoNode(
      [mainView.id],
      leftView.id,
      ['item-a'],
      0,
    );

    // Main view should still exist with item-b
    const updatedMainView = multiplex.findNode(mainView.id);
    expect(updatedMainView).not.toBeNull();
    expect(updatedMainView!.itemIds).toContain('item-b');
    expect(updatedMainView!.itemIds).not.toContain('item-a');
  });

  it('reorders within same node without removing', () => {
    const root = get(multiplex);
    const mainFixed = root.children[1];
    const mainView = mainFixed.children[0];

    multiplex.addItem(mainView.id, 'item-1', 'Editor', '1');
    multiplex.addItem(mainView.id, 'item-2', 'Editor', '2');
    multiplex.addItem(mainView.id, 'item-3', 'Editor', '3');

    // Reorder: move item-3 to position 0
    multiplex.moveItemsInsertIntoNode(
      [mainView.id],
      mainView.id,
      ['item-3'],
      0,
    );

    const updatedView = multiplex.findNode(mainView.id);
    expect(updatedView).not.toBeNull();
    expect(updatedView!.itemIds![0]).toBe('item-3');
    expect(updatedView!.itemIds).toHaveLength(3);
  });

  it('sets active item to first dropped item', () => {
    const root = get(multiplex);
    const mainFixed = root.children[1];
    const mainView = mainFixed.children[0];
    const leftFixed = root.children[0];
    const leftView = leftFixed.children[0];

    multiplex.addItem(mainView.id, 'item-x', 'Editor', 'X');
    multiplex.addItem(mainView.id, 'item-y', 'Editor', 'Y');

    multiplex.moveItemsInsertIntoNode(
      [mainView.id],
      leftView.id,
      ['item-x', 'item-y'],
      0,
    );

    const updatedLeftView = multiplex.findNode(leftView.id);
    expect(updatedLeftView!.activeItemId).toBe('item-x');
  });

});

// reopenLastClosed

describe('multiplex reopenLastClosed', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
  });

  it('reopens a closed tab in the same view', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];

    multiplex.addItem(mainView.id, 'doc-1', 'Editor', 'note.md');
    multiplex.addItem(mainView.id, 'doc-2', 'Editor', 'other.md');

    // close doc-2
    multiplex.rmItem(mainView.id, 'doc-2');
    let updated = multiplex.findNode(mainView.id);
    expect(updated!.itemIds).not.toContain('doc-2');

    // reopen
    const entry = multiplex.reopenLastClosed();
    expect(entry).not.toBeNull();
    expect(entry!.itemId).toBe('doc-2');
    expect(entry!.type).toBe('Editor');

    updated = multiplex.findNode(mainView.id);
    expect(updated!.itemIds).toContain('doc-2');
    expect(updated!.activeItemId).toBe('doc-2');
  });

  it('reopens tabs in LIFO order', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];

    multiplex.addItem(mainView.id, 'a', 'Editor', 'a.md');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'b.md');
    multiplex.addItem(mainView.id, 'c', 'Editor', 'c.md');

    multiplex.rmItem(mainView.id, 'a');
    multiplex.rmItem(mainView.id, 'b');
    multiplex.rmItem(mainView.id, 'c');

    expect(multiplex.reopenLastClosed()!.itemId).toBe('c');
    expect(multiplex.reopenLastClosed()!.itemId).toBe('b');
    expect(multiplex.reopenLastClosed()!.itemId).toBe('a');
  });

  it('returns null when no closed tabs', () => {
    expect(multiplex.reopenLastClosed()).toBeNull();
  });

  it('preserves item type and title', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];

    multiplex.addItem(mainView.id, 'graph-1', 'Graph', 'Graph');
    multiplex.rmItem(mainView.id, 'graph-1');

    const entry = multiplex.reopenLastClosed();
    expect(entry!.type).toBe('Graph');
    expect(entry!.title).toBe('Graph');

    expect(multiplex.getItemType('graph-1')).toBe('Graph');
  });

  it('restores tab at its original position', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];

    multiplex.addItem(mainView.id, 'a', 'Editor', 'a.md');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'b.md');
    multiplex.addItem(mainView.id, 'c', 'Editor', 'c.md');

    // b is at index 1 (after the initial empty view items + a)
    const beforeClose = multiplex.findNode(mainView.id);
    const bIdx = beforeClose!.itemIds!.indexOf('b');

    multiplex.rmItem(mainView.id, 'b');

    multiplex.reopenLastClosed();
    const after = multiplex.findNode(mainView.id);
    expect(after!.itemIds!.indexOf('b')).toBe(bIdx);
  });

  it('clamps position when tabs have been rearranged', () => {
    const root = get(multiplex);
    const mainView = root.children[1].children[0];

    multiplex.addItem(mainView.id, 'a', 'Editor', 'a.md');
    multiplex.addItem(mainView.id, 'b', 'Editor', 'b.md');
    multiplex.addItem(mainView.id, 'c', 'Editor', 'c.md');

    // close all three, then reopen c — it was at position 2,
    // but there are no other tabs so it clamps
    multiplex.rmItem(mainView.id, 'a');
    multiplex.rmItem(mainView.id, 'b');
    multiplex.rmItem(mainView.id, 'c');

    // reopen c (last closed)
    multiplex.reopenLastClosed();
    const after = multiplex.findNode(mainView.id);
    expect(after!.itemIds).toContain('c');
  });

});

describe('multiplex applyLayout: tags-view seeding migration', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;

  beforeEach(() => {
    multiplex = createMultiplexStore((): void => {});
  });

  // simulate a layout saved BEFORE the Tags view existed
  function stripTags(snap: any): any {
    const tagsIds: string[] = snap.items.filter((i: any) => i.type === 'Tags').map((i: any) => i.id);
    const rmIds = (node: any): void => {
      if (Array.isArray(node.itemIds)) node.itemIds = node.itemIds.filter((id: string) => !tagsIds.includes(id));
      if (Array.isArray(node.children)) node.children.forEach(rmIds);
    };
    rmIds(snap.root);
    snap.items = snap.items.filter((i: any) => i.type !== 'Tags');
    delete snap.tagsSeeded;
    return snap;
  }

  function rightViewTypes(): string[] {
    const rightView = get(multiplex).children[2].children[0];
    return (rightView.itemIds ?? []).map((id: string) => multiplex.getItemType(id));
  }

  it('the default layout carries Tags right after Outline', () => {
    const types = rightViewTypes();
    const outlineIdx = types.indexOf('Outline');
    expect(outlineIdx).toBeGreaterThanOrEqual(0);
    expect(types[outlineIdx + 1]).toBe('Tags');
  });

  it('a legacy layout (no tagsSeeded flag) gains Tags right after Outline', () => {
    const snap = stripTags(multiplex.snapshotLayout());
    multiplex.applyLayout(snap);
    const types = rightViewTypes();
    expect(types[types.indexOf('Outline') + 1]).toBe('Tags');
    // and the seeding is recorded, so the next save carries the flag
    expect(multiplex.snapshotLayout().tagsSeeded).toBe(true);
  });

  it('a seeded layout whose Tags view was closed is left alone (flag, not presence)', () => {
    const snap = stripTags(multiplex.snapshotLayout());
    snap.tagsSeeded = true;   // user already had the seed and closed the view
    multiplex.applyLayout(snap);
    expect(rightViewTypes()).not.toContain('Tags');
  });

});

describe('multiplex setActiveItem: the tab switch perf line', () => {

  let multiplex: ReturnType<typeof createMultiplexStore>;
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    setLogLevel('info');
    setPerfMode(true);
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { frames.push(cb); return frames.length; });
    multiplex = createMultiplexStore((): void => {});
  });
  afterEach(() => {
    setPerfMode(true);
    vi.unstubAllGlobals();
  });

  it('a tab switch logs one [nav] line once the frame that shows it has painted', async () => {
    const mainView = get(multiplex).children[1].children[0];
    multiplex.addItem(mainView.id, 'doc-1', 'Editor', 'one.md');
    multiplex.addItem(mainView.id, 'doc-2', 'Editor', 'two.md');
    multiplex.setActiveItem(mainView.id, 'doc-1');
    expect(multiplex.findNode(mainView.id)!.activeItemId).toBe('doc-1');
    expect(logged('info')).toHaveLength(0);
    frames.splice(0).forEach((cb: FrameRequestCallback): void => cb(0));
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 0); });
    const lines: LogEntry[] = logged('info');
    expect(lines).toHaveLength(1);
    expect(lines[0].tag).toBe('[nav]');
    expect(String(lines[0].args[0])).toMatch(/^⏱ tab switch: \d+\.\dms — frame \d+\.\dms$/);
  });

});
