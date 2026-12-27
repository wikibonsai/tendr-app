import { describe, it, expect } from 'vitest';

import { clampMiddle, clampRows, clampToWidth } from '$lib/gui/util/math';
import type { CrumbWidths } from '$lib/gui/util/math';


// bar clamping — ancestors keep head + tail visible (path context reads from
// BOTH ends: root-side situates, nearest-parent locates)

describe('clampMiddle', () => {

  it('short lists pass through unclamped', () => {
    expect(clampMiddle(['a', 'b'], 2, 1)).toEqual({
      clamped: false,
      head: ['a', 'b'],
      tail: [],
      hidden: 0,
    });
  });

  it('does not clamp when only one item would hide (ellipsis would not pay)', () => {
    // head 2 + tail 1 + hidden 1 = 4 items → show all 4
    expect(clampMiddle(['a', 'b', 'c', 'd'], 2, 1)).toEqual({
      clamped: false,
      head: ['a', 'b', 'c', 'd'],
      tail: [],
      hidden: 0,
    });
  });

  it('clamps when two or more items hide', () => {
    expect(clampMiddle(['a', 'b', 'c', 'd', 'e'], 2, 1)).toEqual({
      clamped: true,
      head: ['a', 'b'],
      tail: ['e'],
      hidden: 2,
    });
  });

  it('deep lists keep exactly head + tail', () => {
    const items: string[] = ['r', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'leaf'];
    expect(clampMiddle(items, 2, 1)).toEqual({
      clamped: true,
      head: ['r', 'x1'],
      tail: ['leaf'],
      hidden: 5,
    });
  });

  it('tail-less clamp (children bar) slices head only', () => {
    expect(clampMiddle(['a', 'b', 'c', 'd', 'e'], 3, 0)).toEqual({
      clamped: true,
      head: ['a', 'b', 'c'],
      tail: [],
      hidden: 2,
    });
  });

  it('empty list is a no-op', () => {
    expect(clampMiddle([], 2, 1)).toEqual({
      clamped: false,
      head: [],
      tail: [],
      hidden: 0,
    });
  });

});

// width clamping (ancestor bar) — count-agnostic: keeps as many crumbs from BOTH
// ends as fit the pane, so even a short trail clamps when the view is narrow.

describe('clampToWidth', () => {

  // each crumb 20 wide, current 20, ellipsis 10
  const evenWidths = (n: number): CrumbWidths => ({
    items: Array(n).fill(20),
    current: 20,
    ellipsis: 10,
  });

  it('does not clamp when the whole trail fits', () => {
    // 4 crumbs (80) + current (20) = 100 <= 200
    expect(clampToWidth(['a', 'b', 'c', 'd'], evenWidths(4), 200)).toEqual({
      clamped: false, headCount: 4, tailCount: 0, hidden: 0,
    });
  });

  it('clamps a SHORT trail when the pane is narrow (the fixed-count clamp would not)', () => {
    // 4 crumbs (80) + current (20) = 100 > 70 → must clamp.
    // reserve current(20)+ellipsis(10)=30; avail 70 → 40 left → fits 2 crumbs, front then back.
    expect(clampToWidth(['a', 'b', 'c', 'd'], evenWidths(4), 70)).toEqual({
      clamped: true, headCount: 1, tailCount: 1, hidden: 2,
    });
  });

  it('keeps both ends, alternating front-first, as width allows', () => {
    // 6 crumbs. reserve 30; avail 110 → 80 left → 4 crumbs: front,back,front,back
    expect(clampToWidth(['a', 'b', 'c', 'd', 'e', 'f'], evenWidths(6), 110)).toEqual({
      clamped: true, headCount: 2, tailCount: 2, hidden: 2,
    });
  });

  it('collapses to just the ellipsis + current when nothing else fits', () => {
    // reserve 30; avail 35 → 5 left → no crumb (20) fits
    expect(clampToWidth(['a', 'b', 'c'], evenWidths(3), 35)).toEqual({
      clamped: true, headCount: 0, tailCount: 0, hidden: 3,
    });
  });

  it('empty trail is a no-op', () => {
    expect(clampToWidth([], evenWidths(0), 100)).toEqual({
      clamped: false, headCount: 0, tailCount: 0, hidden: 0,
    });
  });

  it('reserves the caret width from the packing budget when clamped', () => {
    // totalAll 100 > avail 74 → clamp; packAvail 74-4=70 → reserve 30 → 40 left → 2 crumbs
    expect(clampToWidth(['a', 'b', 'c', 'd'], evenWidths(4), 74, 4)).toEqual({
      clamped: true, headCount: 1, tailCount: 1, hidden: 2,
    });
  });

  it('a trail that fits the full width ignores the caret reserve (no caret shown)', () => {
    // totalAll 100 <= avail 100 → unclamped, even though 100 - reserve(30) would not fit
    expect(clampToWidth(['a', 'b', 'c', 'd'], evenWidths(4), 100, 30)).toEqual({
      clamped: false, headCount: 4, tailCount: 0, hidden: 0,
    });
  });

});

// row clamping (children bar) — items are grouped into rendered rows by their
// measured offsetTop; the clamp hides whole rows, not an item count

describe('clampRows', () => {

  it('single row hides nothing', () => {
    expect(clampRows([0, 0, 0], 2)).toEqual({ rows: 1, hidden: 0 });
  });

  it('rows at the clamp boundary hide nothing', () => {
    expect(clampRows([0, 0, 18, 18], 2)).toEqual({ rows: 2, hidden: 0 });
  });

  it('items past the max row count as hidden', () => {
    expect(clampRows([0, 0, 18, 36, 36, 54], 2)).toEqual({ rows: 4, hidden: 3 });
  });

  it('uneven items per row still group by top', () => {
    expect(clampRows([0, 18, 18, 18, 36], 2)).toEqual({ rows: 3, hidden: 1 });
  });

  it('empty measurement is a no-op', () => {
    expect(clampRows([], 2)).toEqual({ rows: 0, hidden: 0 });
  });

});
