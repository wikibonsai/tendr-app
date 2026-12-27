/**
 * tests for the sidebar-layout pure helpers behind routes/+page.svelte —
 * the three-pane [left, main, right] width + visibility arithmetic behind the
 * splitpane resize, the corner toggles, and the collapse-on-zero guard. Pure, so
 * the component just holds the reactive state and applies the returned values (plus
 * the multiplex flexRatio side-effect, which stays in the component)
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

describe('resolveResize', () => {

  it('rejects (returns null) a payload that is not exactly three panes', () => {
    expect(resolveResize([50, 50], base)).toBeNull();
  });

  it('rejects a resize that would collapse a VISIBLE sidebar to ~zero', () => {
    expect(resolveResize([0.5, 79.5, 20], base)).toBeNull();      // left visible, < 1
    expect(resolveResize([20, 79.5, 0.5], base)).toBeNull();      // right visible, < 1
  });

  it('accepts a normal resize and passes the new widths through', () => {
    const next = resolveResize([25, 55, 20], base);
    expect(next?.widths).toEqual([25, 55, 20]);
    expect(next?.leftVisible).toBe(true);
    expect(next?.rightVisible).toBe(true);
  });

  it('dragging a hidden sidebar open flips it visible and adopts the width', () => {
    const collapsed: SidebarState = { ...base, widths: [0, 80, 20], leftVisible: false };
    const next = resolveResize([12, 68, 20], collapsed);
    expect(next?.leftVisible).toBe(true);
    expect(next?.widths[0]).toBe(12);
    expect(next?.lastLeftWidth).toBe(12);
  });

  it('drag-opening below the min width clamps to 5, moving the delta from the main pane', () => {
    const collapsed: SidebarState = { ...base, widths: [0, 80, 20], leftVisible: false };
    const next = resolveResize([3, 77, 20], collapsed);
    expect(next?.widths[0]).toBe(5);
    expect(next?.widths[1]).toBe(75);   // 77 - (5 - 3)
    expect(next?.lastLeftWidth).toBe(5);
  });

});

describe('toggleSidebarState', () => {

  it('collapsing a visible left sidebar saves its width, folds it into main, zeroes it', () => {
    const next = toggleSidebarState('left', base);
    expect(next.leftVisible).toBe(false);
    expect(next.widths[0]).toBe(0);
    expect(next.widths[1]).toBe(80);        // 60 + 20
    expect(next.lastLeftWidth).toBe(20);    // remembered for restore
  });

  it('expanding a hidden left sidebar restores its last width from main', () => {
    const collapsed: SidebarState = { ...base, widths: [0, 80, 20], leftVisible: false, lastLeftWidth: 20 };
    const next = toggleSidebarState('left', collapsed);
    expect(next.leftVisible).toBe(true);
    expect(next.widths[0]).toBe(20);
    expect(next.widths[1]).toBe(60);        // 80 - 20
  });

  it('is symmetric for the right sidebar', () => {
    const next = toggleSidebarState('right', base);
    expect(next.rightVisible).toBe(false);
    expect(next.widths[2]).toBe(0);
    expect(next.widths[1]).toBe(80);
    expect(next.lastRightWidth).toBe(20);
  });

  it('does not mutate the input state', () => {
    const snapshot = JSON.parse(JSON.stringify(base));
    toggleSidebarState('left', base);
    expect(base).toEqual(snapshot);
  });

});

describe('collapsedFromZero', () => {

  it('marks a side hidden only when its width is <= 0', () => {
    expect(collapsedFromZero([0, 100, 20], true, true)).toEqual({ leftVisible: false, rightVisible: true });
    expect(collapsedFromZero([20, 80, 0], true, true)).toEqual({ leftVisible: true, rightVisible: false });
  });

  it('leaves visible sides untouched when both have width', () => {
    expect(collapsedFromZero([20, 60, 20], true, true)).toEqual({ leftVisible: true, rightVisible: true });
  });

});
