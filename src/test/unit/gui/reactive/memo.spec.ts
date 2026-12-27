import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import MemoHarness, { type MemoHarnessApi } from './fixtures/MemoHarness.svelte';
import { reactiveProps } from '../tools/fixtures/reactive-props.svelte';

/**
 * mount the fixture, capture its api, return a teardown. memoDerive uses $derived.by,
 * so its contract can only be exercised inside a live component instance
 */
function mountHarness(initialA: number): { api: MemoHarnessApi; destroy: () => void } {
  let api: MemoHarnessApi | undefined;
  const props = reactiveProps({
    initialA,
    onapi: (a: MemoHarnessApi): void => { api = a; },
  });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, any> = mount(MemoHarness, { target, props });
  flushSync();
  return {
    api: api!,
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

// $derived.by is LAZY: compute() runs on the first READ while dirty, not at mount, and
// several dirty ticks with no read in between collapse into ONE compute. So every
// assertion reads value() first, then checks the compute count.
describe('memoDerive', () => {

  it('computes once, on first read', () => {
    const { api, destroy } = mountHarness(0);
    expect(api.value().n).toBe(0);
    expect(api.computes()).toBe(1);
    destroy();
  });

  it('does NOT recompute when the key is unchanged, even as the input ticks', () => {
    // key = floor(a / 10): 0 → 5 re-runs the derived (a changed) but keeps key === 0,
    // so the guard must skip compute() and hand back the CACHED value.
    const { api, destroy } = mountHarness(0);
    const first = api.value();
    api.setA(5);
    flushSync();
    const second = api.value();
    expect(api.computes()).toBe(1);          // no recompute
    expect(second).toBe(first);              // same reference — the sharp edge of the contract
    expect(second.n).toBe(0);                // cached (stale by design): the key couldn't see a move
    destroy();
  });

  it('recomputes when the key actually changes', () => {
    // crossing a decade (5 → 15) moves floor(a / 10) from 0 to 1 → compute re-runs.
    const { api, destroy } = mountHarness(5);
    const first = api.value();
    expect(first.n).toBe(5);
    api.setA(15);
    flushSync();
    const second = api.value();
    expect(api.computes()).toBe(2);
    expect(second).not.toBe(first);
    expect(second.n).toBe(15);
    destroy();
  });

  it('recomputes once per DISTINCT key, not per read', () => {
    const { api, destroy } = mountHarness(0);
    // read at every tick inside decade 0 — reads can't force a recompute the key doesn't warrant
    expect(api.value().n).toBe(0);
    api.setA(3); flushSync(); api.value();
    api.setA(7); flushSync(); api.value();
    api.setA(9); flushSync(); api.value();
    expect(api.computes()).toBe(1);          // all key 0 → still the initial compute
    api.setA(21); flushSync();
    expect(api.value().n).toBe(21);          // key 0 → 2 → recompute
    expect(api.computes()).toBe(2);
    destroy();
  });

});
