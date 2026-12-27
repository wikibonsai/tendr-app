import { describe, it, expect } from 'vitest';
import { resolveGraphDim } from '$lib/gui/tools/graph/graph-dim';

describe('resolveGraphDim — dim shared across pane <-> zen (no zen VR-force)', () => {

  it('zen does NOT force vr — a 2D graph stays 2D in zen', () => {
    expect(resolveGraphDim(true, '2d')).toBe('2d');
  });

  it('zen preserves whatever dim was persisted (3d stays 3d, vr stays vr)', () => {
    expect(resolveGraphDim(true, '3d')).toBe('3d');
    expect(resolveGraphDim(true, 'vr')).toBe('vr');
  });

  it('the pane restores the persisted dim too', () => {
    expect(resolveGraphDim(false, '3d')).toBe('3d');
    expect(resolveGraphDim(false, 'vr')).toBe('vr');
  });

  it('defaults to 2d when nothing is persisted (pane OR zen)', () => {
    expect(resolveGraphDim(false, undefined)).toBe('2d');
    expect(resolveGraphDim(true, undefined)).toBe('2d');
    expect(resolveGraphDim(true, null)).toBe('2d');
    expect(resolveGraphDim(true, '')).toBe('2d');
  });

  it('an invalid persisted dim falls back to 2d (pane OR zen)', () => {
    expect(resolveGraphDim(false, '4d')).toBe('2d');
    expect(resolveGraphDim(true, 'blob')).toBe('2d');
  });

});
