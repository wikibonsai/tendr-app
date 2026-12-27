/**
 * splitAndFocus — the shared split action: split the node, then focus the new pane.
 * Locks the contract every split trigger relies on so they can't drift
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import { splitAndFocus } from '$lib/gui/multiplex/split-action';
import type { MultiplexStore } from '$lib/gui/context';

describe('splitAndFocus', () => {

  let activeNodeId: Writable<string>;

  beforeEach(() => { activeNodeId = writable(''); });

  it('splits then focuses the returned new view', () => {
    const multiplex = { splitNode: vi.fn(() => 'new-view-id') } as unknown as MultiplexStore;
    const id = splitAndFocus(multiplex, activeNodeId, 'old', 'horizontal');
    expect(multiplex.splitNode).toHaveBeenCalledWith('old', 'horizontal');
    expect(id).toBe('new-view-id');
    expect(get(activeNodeId)).toBe('new-view-id');
  });

  it('leaves focus unchanged when nothing split (null)', () => {
    activeNodeId.set('old');
    const multiplex = { splitNode: vi.fn(() => null) } as unknown as MultiplexStore;
    const id = splitAndFocus(multiplex, activeNodeId, 'old', 'vertical');
    expect(id).toBeNull();
    expect(get(activeNodeId)).toBe('old');
  });

});
