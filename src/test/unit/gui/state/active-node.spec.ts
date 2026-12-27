/**
 * tests for the active-node persistence helpers behind routes/+page.svelte —
 * which pane to re-activate on load, and writing the active-node pointers to storage
 */
import { describe, it, expect, vi } from 'vitest';
import { resolveActiveNode, persistActiveNode, ACTIVE_NODE_KEY, ACTIVE_NODE_WITH_EDITOR_KEY } from '$lib/gui/state/active-node';

describe('resolveActiveNode', () => {

  it('returns null when there is no editor pane (leave the pointers as-is)', () => {
    expect(resolveActiveNode('n1', null)).toBeNull();
    expect(resolveActiveNode(null, null)).toBeNull();
  });

  it('keeps the stored node when it still matches the first editor pane', () => {
    expect(resolveActiveNode('n2', 'n2')).toBe('n2');
  });

  it('falls back to the first editor pane when the stored node no longer matches', () => {
    // a restored layout whose active pane changed → prefer the live first editor pane
    expect(resolveActiveNode('stale', 'n5')).toBe('n5');
  });

  it('uses the first editor pane when nothing is stored', () => {
    expect(resolveActiveNode(null, 'n1')).toBe('n1');
  });

});

describe('persistActiveNode', () => {

  it('writes both active-node keys to the store', () => {
    const store = { getItem: vi.fn(), setItem: vi.fn() };
    persistActiveNode(store, 'a1', 'a2');
    expect(store.setItem).toHaveBeenCalledWith(ACTIVE_NODE_KEY, 'a1');
    expect(store.setItem).toHaveBeenCalledWith(ACTIVE_NODE_WITH_EDITOR_KEY, 'a2');
  });

});
