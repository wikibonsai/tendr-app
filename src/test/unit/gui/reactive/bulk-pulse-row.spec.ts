/**
 * tests for useBulkPulseRow — the consumer-side bulk-pulse latch shared by the context
 * accordion rows (ContextItem / ContextList). Locks the two non-obvious behaviors the
 * latch encodes (seed-0 mount, expand-waits-for-expandable) plus manual-toggle precedence.
 * Runs in a mounted fixture because $state/$effect need a live component instance
 */
import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import BulkPulseRowHarness, { type BulkPulseRowHarnessApi } from './fixtures/BulkPulseRowHarness.svelte';
import { reactiveProps } from '../tools/fixtures/reactive-props.svelte';

interface HarnessProps {
  bulkSeq: number;
  bulkMode: 'expand' | 'collapse';
  expandable: boolean;
  initialExpanded?: boolean;
  onpersist?: (expanded: boolean) => void;
  onapi: (api: BulkPulseRowHarnessApi) => void;
}

function mountRow(init: Omit<HarnessProps, 'onapi'>): {
  api: BulkPulseRowHarnessApi;
  props: HarnessProps;
  destroy: () => void;
} {
  let api: BulkPulseRowHarnessApi | undefined;
  const props: HarnessProps = reactiveProps({
    ...init,
    onapi: (a: BulkPulseRowHarnessApi): void => { api = a; },
  });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, any> = mount(BulkPulseRowHarness, { target, props });
  flushSync();
  return { api: api!, props, destroy: (): void => { unmount(instance); target.remove(); } };
}

describe('useBulkPulseRow', () => {

  it('at mount (seq 0) does NOT collapse a persisted-expanded row', () => {
    // fresh pane mounts at bulkSeq 0 = "no pulse yet" — the default-collapse mode must
    // not stomp the row's restored expand state.
    const { api, destroy } = mountRow({ bulkSeq: 0, bulkMode: 'collapse', expandable: true, initialExpanded: true });
    expect(api.expanded()).toBe(true);
    destroy();
  });

  it('applies a collapse pulse and persists it', () => {
    const onpersist = vi.fn();
    const { api, props, destroy } = mountRow({ bulkSeq: 0, bulkMode: 'collapse', expandable: true, initialExpanded: true, onpersist });
    props.bulkSeq = 1;
    flushSync();
    expect(api.expanded()).toBe(false);
    expect(onpersist).toHaveBeenLastCalledWith(false);
    destroy();
  });

  it('holds an expand pulse until the row becomes expandable, then applies it', () => {
    const onpersist = vi.fn();
    const { api, props, destroy } = mountRow({ bulkSeq: 0, bulkMode: 'collapse', expandable: false, initialExpanded: false, onpersist });
    // expand pulse arrives while not expandable → deferred, not applied
    props.bulkSeq = 1; props.bulkMode = 'expand';
    flushSync();
    expect(api.expanded()).toBe(false);
    expect(onpersist).not.toHaveBeenCalled();
    // count resolves → the pending expand fires
    props.expandable = true;
    flushSync();
    expect(api.expanded()).toBe(true);
    expect(onpersist).toHaveBeenLastCalledWith(true);
    destroy();
  });

  it('a manual toggle wins over a pending expand (clears it)', () => {
    const { api, props, destroy } = mountRow({ bulkSeq: 0, bulkMode: 'collapse', expandable: false, initialExpanded: true });
    // pending expand while not expandable
    props.bulkSeq = 1; props.bulkMode = 'expand';
    flushSync();
    // user manually collapses — should clear the pending expand
    api.toggle();
    flushSync();
    expect(api.expanded()).toBe(false);
    // the row becomes expandable — the (now-cleared) pending expand must NOT resurrect it
    props.expandable = true;
    flushSync();
    expect(api.expanded()).toBe(false);
    destroy();
  });

  it('re-fires on a new seq even when the mode repeats', () => {
    const { api, props, destroy } = mountRow({ bulkSeq: 1, bulkMode: 'collapse', expandable: true, initialExpanded: true });
    flushSync();
    expect(api.expanded()).toBe(false);          // first collapse applied
    api.toggle();                                 // user re-expands
    flushSync();
    expect(api.expanded()).toBe(true);
    props.bulkSeq = 2;                            // same mode, new seq → re-fires
    flushSync();
    expect(api.expanded()).toBe(false);
    destroy();
  });

  it('works without a rowToggle (non-persisting pane) — no throw', () => {
    const { api, props, destroy } = mountRow({ bulkSeq: 0, bulkMode: 'collapse', expandable: true, initialExpanded: true });
    props.bulkSeq = 1;
    flushSync();
    expect(api.expanded()).toBe(false);
    destroy();
  });

});
