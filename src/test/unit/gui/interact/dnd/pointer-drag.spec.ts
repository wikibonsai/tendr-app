import { describe, it, expect } from 'vitest';
import { decideDragPayload, reorderSlice, translateRenderedSlot, zoneAccepts, DRAG_THRESHOLD_PX, slotFromPointer, slotIndicatorPos } from '$lib/gui/interact/dnd/pointer-drag';

/** DOMRect-shaped stubs for the drop-slot geometry (only the fields it reads) */
function hRect(left: number, width: number): { left: number; right: number; width: number; top: number; bottom: number; height: number } {
  return { left, right: left + width, width, top: 0, bottom: 20, height: 20 };
}
function vRect(top: number, height: number): { left: number; right: number; width: number; top: number; bottom: number; height: number } {
  return { left: 0, right: 20, width: 20, top, bottom: top + height, height };
}

describe('pointer-drag: payload decision', () => {

  const a = { itemId: 'a', nodeId: 'n1' };
  const b = { itemId: 'b', nodeId: 'n1' };
  const c = { itemId: 'c', nodeId: 'n2' };

  it('pressing an unselected tab drags THAT tab (stale payloads never win)', () => {
    expect(decideDragPayload([a], b)).toEqual([b]);
    expect(decideDragPayload([], b)).toEqual([b]);
  });

  it('pressing a tab inside the multi-selection drags the whole selection', () => {
    expect(decideDragPayload([a, b], b)).toEqual([a, b]);
  });

  it('same itemId in a DIFFERENT pane is not "in selection"', () => {
    expect(decideDragPayload([{ itemId: 'a', nodeId: 'n2' }], a)).toEqual([a]);
  });

  it('selection spanning panes stays intact when a member is pressed', () => {
    expect(decideDragPayload([a, c], c)).toEqual([a, c]);
  });

});

describe('pointer-drag: threshold', () => {

  it('is a small slop, not zero (clicks with jitter must stay clicks)', () => {
    expect(DRAG_THRESHOLD_PX).toBeGreaterThanOrEqual(3);
    expect(DRAG_THRESHOLD_PX).toBeLessThanOrEqual(8);
  });

});

describe('pointer-drag: rendered-slot translation (the 0f86ce1 bug, guarded)', () => {

  // rendered list hides 'x' (a disabled tool) — unfiltered indices shift past it
  const all = ['a', 'x', 'b', 'c'];
  const rendered = ['a', 'b', 'c'];

  it('slots before the hidden item map straight through', () => {
    expect(translateRenderedSlot(0, rendered, all)).toBe(0);
  });

  it('slots after the hidden item account for it', () => {
    expect(translateRenderedSlot(1, rendered, all)).toBe(2);
    expect(translateRenderedSlot(2, rendered, all)).toBe(3);
  });

  it('end-of-list slot inserts after the last RENDERED item', () => {
    expect(translateRenderedSlot(3, rendered, all)).toBe(4);
  });

  it('empty rendered list appends to the unfiltered end', () => {
    expect(translateRenderedSlot(0, [], all)).toBe(4);
  });

});

describe('pointer-drag: in-list reorder (activity bar)', () => {

  const order = ['zen', 'wizard', 'graph', 'daily'];

  it('moves an item toward the front', () => {
    expect(reorderSlice(order, ['graph'], 0)).toEqual(['graph', 'zen', 'wizard', 'daily']);
  });

  it('moves an item toward the back (slot counted BEFORE removal)', () => {
    // slot 3 = "before daily" in the still-intact list → zen lands at index 2
    expect(reorderSlice(order, ['zen'], 3)).toEqual(['wizard', 'graph', 'zen', 'daily']);
  });

  it('end-of-list slot appends', () => {
    expect(reorderSlice(order, ['zen'], 4)).toEqual(['wizard', 'graph', 'daily', 'zen']);
  });

  it('dropping an item onto its own slot is a no-op', () => {
    expect(reorderSlice(order, ['wizard'], 1)).toEqual(order);
    expect(reorderSlice(order, ['wizard'], 2)).toEqual(order);
  });

  it('multi-item drags keep their relative order', () => {
    expect(reorderSlice(order, ['zen', 'graph'], 4)).toEqual(['wizard', 'daily', 'zen', 'graph']);
  });

  it('unknown dragged ids are ignored', () => {
    expect(reorderSlice(order, ['nope'], 0)).toEqual(order);
  });

});

describe('pointer-drag: zone kind acceptance', () => {

  const over = () => {}; const drop = () => {};

  it('zones default to multiplex items only', () => {
    expect(zoneAccepts({ over, drop }, 'multiplex-items')).toBe(true);
    expect(zoneAccepts({ over, drop }, 'knowtree-node')).toBe(false);
  });

  it('declared kinds gate exactly', () => {
    expect(zoneAccepts({ kinds: ['knowtree-node'], over, drop }, 'knowtree-node')).toBe(true);
    expect(zoneAccepts({ kinds: ['knowtree-node'], over, drop }, 'multiplex-items')).toBe(false);
  });

});

describe('pointer-drag: drop-slot geometry (shared by the icon rails)', () => {

  // three 20px icons; horizontal at x=0,20,40 · vertical at y=0,20,40
  const hRects = [hRect(0, 20), hRect(20, 20), hRect(40, 20)];
  const vRects = [vRect(0, 20), vRect(20, 20), vRect(40, 20)];

  it('slotFromPointer (x): index of the first rect whose horizontal midpoint the pointer is before', () => {
    expect(slotFromPointer(hRects, 5, 'x')).toBe(0);    // < 10 (first mid)
    expect(slotFromPointer(hRects, 25, 'x')).toBe(1);   // past mid0 (10), before mid1 (30)
    expect(slotFromPointer(hRects, 45, 'x')).toBe(2);   // past mid1 (30), before mid2 (50)
  });

  it('slotFromPointer (y): same, on the vertical axis', () => {
    expect(slotFromPointer(vRects, 5, 'y')).toBe(0);
    expect(slotFromPointer(vRects, 25, 'y')).toBe(1);
  });

  it('slotFromPointer: returns length (append) past every midpoint, 0 for an empty strip', () => {
    expect(slotFromPointer(hRects, 100, 'x')).toBe(3);
    expect(slotFromPointer([], 100, 'x')).toBe(0);
  });

  it('slotIndicatorPos (y, no scroll): interior slot → target top, minus container top', () => {
    const rects = [vRect(100, 20), vRect(120, 20), vRect(140, 20)];
    expect(slotIndicatorPos(rects, 1, 'y', 100)).toBe(20);   // 120 - 100
  });

  it('slotIndicatorPos (y): appending → last rect bottom, minus container top', () => {
    const rects = [vRect(100, 20), vRect(120, 20), vRect(140, 20)];
    expect(slotIndicatorPos(rects, 3, 'y', 100)).toBe(60);   // 160 - 100
  });

  it('slotIndicatorPos (x, scrolled): adds scroll back for a horizontally-scrolled strip', () => {
    const rects = [hRect(100, 20), hRect(120, 20), hRect(140, 20)];
    // interior: target.left - containerLeft + scrollLeft = 120 - 100 + 8
    expect(slotIndicatorPos(rects, 1, 'x', 100, 8)).toBe(28);
    // append: last.right - containerLeft + scrollLeft = 160 - 100 + 8
    expect(slotIndicatorPos(rects, 3, 'x', 100, 8)).toBe(68);
  });

});
