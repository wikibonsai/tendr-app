/**
 * the sidebars: both sides' widths and visibility beside the main column. A toggle, a reveal,
 * a resize, a pane's size report and a loaded layout each land in the store with no component
 * between, and the collapse state follows
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import { createSidebars, type Sidebars } from '$lib/gui/state/sidebars';
import type { SidebarState } from '$lib/gui/state/sidebar-layout';

describe('createSidebars', () => {

  // happy path

  it('happy path: both sides start open at the default widths', () => {
    const sidebars: Sidebars = createSidebars();
    expect(get(sidebars)).toEqual({ widths: [20, 60, 20], leftVisible: true, rightVisible: true, lastLeftWidth: 20, lastRightWidth: 20 });
  });

  it('collapsed defaults to both-open and follows a toggle per side', () => {
    const sidebars: Sidebars = createSidebars();
    expect(get(sidebars.collapsed)).toEqual({ left: false, right: false });
    sidebars.toggle('left');
    expect(get(sidebars.collapsed)).toEqual({ left: true, right: false });
    sidebars.toggle('left');
    expect(get(sidebars.collapsed)).toEqual({ left: false, right: false });
  });

  it('a toggle folds a side into the main pane, and the next one restores it', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.toggle('right');
    expect(get(sidebars).widths).toEqual([20, 80, 0]);
    sidebars.toggle('right');
    expect(get(sidebars).widths).toEqual([20, 60, 20]);
  });

  it('a reveal into a collapsed side shows it at its last width, with no component between', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.toggle('left');
    sidebars.reveal('left');
    expect(get(sidebars).leftVisible).toBe(true);
    expect(get(sidebars).widths).toEqual([20, 60, 20]);
  });

  it('a resize lands in the store and returns the state it applied', () => {
    const sidebars: Sidebars = createSidebars();
    const next: SidebarState | null = sidebars.resize([30, 50, 20]);
    expect(next?.widths).toEqual([30, 50, 20]);
    expect(get(sidebars)).toEqual(next);
  });

  it('a pane reports its size: that width changes, the others stay', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.setWidth(0, 25);
    expect(get(sidebars).widths).toEqual([25, 60, 20]);
  });

  it('a loaded layout sets the widths, and a side at zero width is hidden', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.load([0, 75, 25]);
    expect(get(sidebars)).toEqual({ widths: [0, 75, 25], leftVisible: false, rightVisible: true, lastLeftWidth: 20, lastRightWidth: 20 });
  });

  // edge case

  it('a reveal into a visible side leaves it as it is', () => {
    const sidebars: Sidebars = createSidebars();
    const before: SidebarState = get(sidebars);
    sidebars.reveal('right');
    expect(get(sidebars)).toBe(before);
  });

  it('a layout loaded after a collapse shows each side the layout gives a width', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.toggle('left');
    sidebars.load([20, 60, 20]);
    expect(get(sidebars.collapsed)).toEqual({ left: false, right: false });
  });

  it('a layout loaded after a collapse restores a hidden side to the default width', () => {
    const sidebars: Sidebars = createSidebars();
    sidebars.resize([30, 50, 20]);
    sidebars.toggle('left');   // the left side remembers 30
    sidebars.load([0, 80, 20]);
    sidebars.toggle('left');
    expect(get(sidebars).widths).toEqual([20, 60, 20]);
  });

  // failure

  it('a refused resize returns null and changes nothing', () => {
    const sidebars: Sidebars = createSidebars();
    const before: SidebarState = get(sidebars);
    expect(sidebars.resize([0.5, 79.5, 20])).toBeNull();   // a visible side cannot drop to zero
    expect(get(sidebars)).toBe(before);
  });

});
