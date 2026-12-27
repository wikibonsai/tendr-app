/** decidePreviewSync — the preview-cache sync branch table behind Editor.svelte */
import { describe, it, expect } from 'vitest';
import { decidePreviewSync } from '$lib/gui/tools/editor/preview/preview-sync';

const base = { hasDoc: true, cacheHit: false, isNewItem: false, showPreview: false };

describe('decidePreviewSync', () => {

  it('clears when there is no doc (dominates every other flag)', () => {
    expect(decidePreviewSync({ ...base, hasDoc: false, cacheHit: true, isNewItem: true, showPreview: true })).toBe('clear');
  });

  it('applies the cached render on a hit (before the new-item branches)', () => {
    expect(decidePreviewSync({ ...base, cacheHit: true, isNewItem: true, showPreview: true })).toBe('apply-cached');
  });

  it('renders now on a tab switch while preview is visible', () => {
    expect(decidePreviewSync({ ...base, isNewItem: true, showPreview: true })).toBe('render-now');
  });

  it('warms deferred on a tab switch while preview is hidden', () => {
    expect(decidePreviewSync({ ...base, isNewItem: true, showPreview: false })).toBe('warm-deferred');
  });

  it('warms debounced when the same doc is edited (cache miss, not a new item)', () => {
    expect(decidePreviewSync({ ...base, isNewItem: false })).toBe('warm-debounced');
    // showPreview is irrelevant on the same-item edit path
    expect(decidePreviewSync({ ...base, isNewItem: false, showPreview: true })).toBe('warm-debounced');
  });

});
