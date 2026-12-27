/**
 * caudex store: signals only. Views subscribe here for change notices and call
 * synth.caudex for everything else, so the store carries no core method
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';
import { createCaudexSignals } from '$lib/gui/state/caudex';
import type { CaudexSignals } from '$lib/gui/context';

const SIGNAL_KEYS: string[] = ['lastIndexed', 'loading', 'ready', 'revision', 'treePending', 'treeRevision', 'webRevision'];

describe('createCaudexSignals', () => {

  it('holds exactly the signals and no core methods', () => {
    const store: CaudexSignals = createCaudexSignals();
    expect(Object.keys(store).sort()).toEqual([...SIGNAL_KEYS, 'onChange'].sort());
  });

  it('every entry is a subscribable writable', () => {
    const store: Record<string, unknown> = createCaudexSignals();
    for (const key of SIGNAL_KEYS) {
      expect(typeof (store[key] as { subscribe?: unknown }).subscribe, key).toBe('function');
    }
  });

  it('onChange feeds the writables', () => {
    const store: CaudexSignals = createCaudexSignals();
    store.onChange({ loading: true, ready: true, lastIndexed: 7, revision: 3, treeRevision: 2, treePending: true, webRevision: 1 });
    expect(get(store.loading)).toBe(true);
    expect(get(store.ready)).toBe(true);
    expect(get(store.lastIndexed)).toBe(7);
    expect(get(store.revision)).toBe(3);
    expect(get(store.treeRevision)).toBe(2);
    expect(get(store.treePending)).toBe(true);
    expect(get(store.webRevision)).toBe(1);
  });

});
