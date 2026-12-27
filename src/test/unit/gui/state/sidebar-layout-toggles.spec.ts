/**
 * sidebar-layout — remaining branch tier. Sibling sidebar-layout.spec.ts pins the
 * mainstream resize/toggle arithmetic; this file pins the leftover branches: the
 * already-zero-width toggle restore, the RIGHT-side drag-open (incl. the clamp),
 * expanding a hidden right sidebar, and collapsedFromZero with both sides at zero
 */
import { describe, it, expect } from 'vitest';
import { resolveResize, toggleSidebarState, collapsedFromZero, type SidebarState } from '$lib/gui/state/sidebar-layout';

const base: SidebarState = {
  widths: [20, 60, 20],
  leftVisible: true,
  rightVisible: true,
  lastLeftWidth: 20,
  lastRightWidth: 20,
};

describe('resolveResize — right-side drag-open', () => {

  it('dragging a hidden RIGHT sidebar open flips it visible and adopts the width', () => {
    const collapsed: SidebarState = { ...base, widths: [20, 80, 0], rightVisible: false };
    const next = resolveResize([20, 68, 12], collapsed);
    expect(next?.rightVisible).toBe(true);
    expect(next?.widths[2]).toBe(12);
    expect(next?.lastRightWidth).toBe(12);
  });

  it('right drag-open below the min clamps to 5, taking the delta from main', () => {
    const collapsed: SidebarState = { ...base, widths: [20, 80, 0], rightVisible: false };
    const next = resolveResize([20, 77, 3], collapsed);
    expect(next?.widths[2]).toBe(5);
    expect(next?.widths[1]).toBe(75);   // 77 - (5 - 3)
    expect(next?.lastRightWidth).toBe(5);
  });

  it('rejects a payload with MORE than three panes too', () => {
    expect(resolveResize([10, 40, 40, 10], base)).toBeNull();
  });

});

describe('toggleSidebarState — collapse when the width is already zero', () => {

  // a visible-flagged sidebar can sit at width 0 (e.g. state restored mid-drag);
  // collapsing then RESTORES the remembered width before folding it into main, so
  // the toggle stays an involution instead of zeroing the restore width.

  it('left: folds the REMEMBERED width into main and keeps it for the re-open', () => {
    const zeroed: SidebarState = { ...base, widths: [0, 80, 20], leftVisible: true, lastLeftWidth: 15 };
    const next = toggleSidebarState('left', zeroed);
    expect(next.leftVisible).toBe(false);
    expect(next.widths[0]).toBe(0);
    expect(next.widths[1]).toBe(95);        // 80 + restored 15
    expect(next.lastLeftWidth).toBe(15);    // restore width preserved
  });

  it('right: symmetric', () => {
    const zeroed: SidebarState = { ...base, widths: [20, 80, 0], rightVisible: true, lastRightWidth: 15 };
    const next = toggleSidebarState('right', zeroed);
    expect(next.rightVisible).toBe(false);
    expect(next.widths[2]).toBe(0);
    expect(next.widths[1]).toBe(95);
    expect(next.lastRightWidth).toBe(15);
  });

  it('expanding a hidden RIGHT sidebar restores its last width from main', () => {
    const collapsed: SidebarState = { ...base, widths: [20, 80, 0], rightVisible: false, lastRightWidth: 20 };
    const next = toggleSidebarState('right', collapsed);
    expect(next.rightVisible).toBe(true);
    expect(next.widths[2]).toBe(20);
    expect(next.widths[1]).toBe(60);        // 80 - 20
  });

});

describe('collapsedFromZero — both sides', () => {

  it('marks both hidden when both widths are zero', () => {
    expect(collapsedFromZero([0, 100, 0], true, true)).toEqual({ leftVisible: false, rightVisible: false });
  });

  it('never resurrects an already-hidden side just because it has width', () => {
    expect(collapsedFromZero([20, 60, 20], false, false)).toEqual({ leftVisible: false, rightVisible: false });
  });

});
