import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clampToViewport } from '$lib/gui/interact/popover-position';

describe('clampToViewport', () => {

  beforeEach(() => {
    // simulate a 1200x800 viewport
    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('places popup at anchor when it fits', () => {
    const pos = clampToViewport(100, 100, 200, 150);
    expect(pos).toEqual({ left: 100, top: 100 });
  });

  it('applies padding offset', () => {
    const pos = clampToViewport(100, 100, 200, 150, 12);
    expect(pos).toEqual({ left: 112, top: 112 });
  });

  it('flips left when overflowing right edge', () => {
    const pos = clampToViewport(1100, 100, 200, 150, 12);
    // 1100 - 200 - 12 = 888
    expect(pos).toEqual({ left: 888, top: 112 });
  });

  it('flips up when overflowing bottom edge', () => {
    const pos = clampToViewport(100, 700, 200, 150, 12);
    // 700 - 150 - 12 = 538
    expect(pos).toEqual({ left: 112, top: 538 });
  });

  it('flips both when overflowing bottom-right corner', () => {
    const pos = clampToViewport(1100, 700, 200, 150, 12);
    expect(pos).toEqual({ left: 888, top: 538 });
  });

  it('clamps to 0 when flipped position would be negative', () => {
    const pos = clampToViewport(50, 50, 1300, 900, 12);
    expect(pos).toEqual({ left: 0, top: 0 });
  });

  it('works with zero padding', () => {
    const pos = clampToViewport(1100, 100, 200, 150, 0);
    // 1100 - 200 - 0 = 900
    expect(pos).toEqual({ left: 900, top: 100 });
  });

  it('handles exact fit at viewport edge', () => {
    // 1000 + 0 + 200 = 1200 = viewport width, should NOT flip
    const pos = clampToViewport(1000, 650, 200, 150);
    expect(pos).toEqual({ left: 1000, top: 650 });
  });

  it('flips when exceeding by 1px', () => {
    // 1001 + 0 + 200 = 1201 > 1200, should flip
    const pos = clampToViewport(1001, 651, 200, 150);
    expect(pos).toEqual({ left: 801, top: 501 });
  });

});
