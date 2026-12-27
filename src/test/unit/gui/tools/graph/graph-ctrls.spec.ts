/**
 * tests for sanitizeGraphCtrls — the whitelist applied to the graph ctrl blob
 * restored from settings.json. The saved blob is spread OVER the graph's defaults,
 * so a stale/corrupted settings.json must not smuggle in invalid kind/dim values
 * or unknown keys. Characterizes the fn Graph.svelte applies
 */
import { describe, it, expect } from 'vitest';
import { isGraphDim, isGraphKind, sanitizeGraphCtrls, stripHoverPreviewCtrl } from '$lib/gui/tools/graph/graph-ctrls';

describe('isGraphKind / isGraphDim', () => {

  it('accept the treehouze kinds and dims', () => {
    expect(isGraphKind('tree')).toBe(true);
    expect(isGraphKind('web')).toBe(true);
    expect(isGraphKind('hybrid')).toBe(true);
    expect(isGraphDim('2d')).toBe(true);
    expect(isGraphDim('ar')).toBe(true);
  });

  it('refuse anything else, including non-strings', () => {
    expect(isGraphKind('blob')).toBe(false);
    expect(isGraphKind('')).toBe(false);
    expect(isGraphKind(undefined)).toBe(false);
    expect(isGraphDim('4d')).toBe(false);
    expect(isGraphDim(3)).toBe(false);
    expect(isGraphDim(null)).toBe(false);
  });

});

describe('sanitizeGraphCtrls', () => {

  it('empty input -> empty object (defaults untouched)', () => {
    expect(sanitizeGraphCtrls({})).toEqual({});
  });

  it('keeps a valid kind and dim', () => {
    expect(sanitizeGraphCtrls({ kind: 'tree', dim: '3d' })).toEqual({ kind: 'tree', dim: '3d' });
    expect(sanitizeGraphCtrls({ kind: 'web', dim: 'vr' })).toEqual({ kind: 'web', dim: 'vr' });
  });

  it('drops an invalid kind (a mid-init snapshot must not poison the restore)', () => {
    expect(sanitizeGraphCtrls({ kind: 'blob', dim: '2d' })).toEqual({ dim: '2d' });
    expect(sanitizeGraphCtrls({ kind: '' })).toEqual({});
  });

  it('drops an invalid dim', () => {
    expect(sanitizeGraphCtrls({ kind: 'hybrid', dim: '4d' })).toEqual({ kind: 'hybrid' });
  });

  it('keeps whitelisted boolean keys, both true and false', () => {
    expect(sanitizeGraphCtrls({ fix: true, follow: false, glow: true }))
      .toEqual({ fix: true, follow: false, glow: true });
    expect(sanitizeGraphCtrls({ nodesize: true, autosync: false, click: true, drag: false, hover: true, select: false }))
      .toEqual({ nodesize: true, autosync: false, click: true, drag: false, hover: true, select: false });
  });

  it('drops preview — the pane toggle persists in views.hover.Graph, not views.graph', () => {
    expect(sanitizeGraphCtrls({ preview: false })).toEqual({});
    expect(sanitizeGraphCtrls({ preview: true, fix: true })).toEqual({ fix: true });
  });

  it('drops whitelisted keys carrying non-boolean values', () => {
    expect(sanitizeGraphCtrls({ fix: 'yes', follow: 1, glow: null } as unknown as GraphViewSettings))
      .toEqual({});
  });

  it('drops unknown keys entirely', () => {
    expect(sanitizeGraphCtrls({ hybrid3d: 'relief', enabled: true, evil: '<script>' } as unknown as GraphViewSettings))
      .toEqual({});
  });

});

describe('stripHoverPreviewCtrl', () => {

  it('removes preview from a ctrl snapshot before it persists to views.graph', () => {
    expect(stripHoverPreviewCtrl({ kind: 'hybrid', preview: false, fix: true }))
      .toEqual({ kind: 'hybrid', fix: true });
  });

  it('leaves a preview-less snapshot as-is', () => {
    expect(stripHoverPreviewCtrl({ kind: 'web', glow: true })).toEqual({ kind: 'web', glow: true });
  });

});
