/**
 * tests for createFocusSync — the window-focus disk reconcile behind +page.svelte.
 * The value is the posture: the cooldown gates attempts, the two legs (buffers, index) are
 * independent, a change signals once, and a FAILED pass surfaces the error and never
 * consumes the cooldown (the next focus retries immediately). The legs are injected, so
 * this exercises the conductor, not the stores
 */
import { describe, it, expect, vi } from 'vitest';
import { createFocusSync, SYNC_COOLDOWN_MS, type FocusSyncDeps } from '$lib/gui/state/focus-sync';

function harness(opts?: { docs?: () => Promise<number>; index?: () => Promise<number> }) {
  let clock: number = 100_000;
  const deps: FocusSyncDeps = {
    hasVault: vi.fn((): boolean => true),
    now: (): number => clock,
    syncDocuments: vi.fn(opts?.docs ?? (async (): Promise<number> => 0)),
    syncIndex: vi.fn(opts?.index ?? (async (): Promise<number> => 0)),
    onChanged: vi.fn(),
    onError: vi.fn(),
    onRecovered: vi.fn(),
  };
  return { deps, sync: createFocusSync(deps), tick: (ms: number): void => { clock += ms; } };
}

describe('createFocusSync', () => {

  // success path

  it('runs both legs, buffers before the index', async () => {
    const order: string[] = [];
    const { deps, sync } = harness({
      docs: async (): Promise<number> => { order.push('docs'); return 0; },
      index: async (): Promise<number> => { order.push('index'); return 0; },
    });
    await sync.onFocus();
    expect(order).toEqual(['docs', 'index']);
    expect(deps.onError).not.toHaveBeenCalled();
  });

  it('signals onChanged ONCE when either leg applied changes', async () => {
    const { deps, sync } = harness({ index: async (): Promise<number> => 2 });
    await sync.onFocus();
    expect(deps.onChanged).toHaveBeenCalledTimes(1);
  });

  it('a clean pass with no changes signals nothing', async () => {
    const { deps, sync } = harness();
    await sync.onFocus();
    expect(deps.onChanged).not.toHaveBeenCalled();
    expect(deps.onRecovered).not.toHaveBeenCalled();
  });

  // guards

  it('no vault → no-op (no legs run)', async () => {
    const { deps, sync } = harness();
    deps.hasVault = (): boolean => false;
    await sync.onFocus();
    expect(deps.syncDocuments).not.toHaveBeenCalled();
    expect(deps.syncIndex).not.toHaveBeenCalled();
  });

  it('a second focus inside the cooldown is a no-op; after it elapses the sync runs again', async () => {
    const { deps, sync, tick } = harness();
    await sync.onFocus();
    tick(SYNC_COOLDOWN_MS - 1);
    await sync.onFocus();
    expect(deps.syncDocuments).toHaveBeenCalledTimes(1);
    tick(1);
    await sync.onFocus();
    expect(deps.syncDocuments).toHaveBeenCalledTimes(2);
  });

  // failure paths

  it('FAILURE: a rejected index sync surfaces via onError and NEVER throws out', async () => {
    const { deps, sync } = harness({ index: async (): Promise<number> => { throw new Error('EACCES: walk denied'); } });
    await expect(sync.onFocus()).resolves.toBeUndefined();
    expect(deps.onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('EACCES') }));
  });

  it('FAILURE: a rejected buffer sync does NOT starve the index leg (both run, both surface)', async () => {
    const { deps, sync } = harness({
      docs: async (): Promise<number> => { throw new Error('EIO: buffer read'); },
      index: async (): Promise<number> => 1,
    });
    await sync.onFocus();
    expect(deps.syncIndex).toHaveBeenCalledTimes(1);
    expect(deps.onChanged).toHaveBeenCalledTimes(1);   // the index leg's change still signals
    expect(deps.onError).toHaveBeenCalledTimes(1);
  });

  it('FAILURE: a failed pass never consumes the cooldown — the very next focus retries', async () => {
    let fail: boolean = true;
    const { deps, sync, tick } = harness({
      index: async (): Promise<number> => { if (fail) throw new Error('EACCES'); return 1; },
    });
    await sync.onFocus();
    fail = false;
    tick(1);   // well inside the cooldown
    await sync.onFocus();
    expect(deps.syncIndex).toHaveBeenCalledTimes(2);
    expect(deps.onChanged).toHaveBeenCalledTimes(1);
  });

  it('RECOVERY: a clean pass after a failed one signals onRecovered exactly once', async () => {
    let fail: boolean = true;
    const { deps, sync, tick } = harness({
      index: async (): Promise<number> => { if (fail) throw new Error('EACCES'); return 0; },
    });
    await sync.onFocus();
    expect(deps.onRecovered).not.toHaveBeenCalled();
    fail = false;
    tick(SYNC_COOLDOWN_MS);
    await sync.onFocus();
    tick(SYNC_COOLDOWN_MS);
    await sync.onFocus();   // steady state: no re-signal
    expect(deps.onRecovered).toHaveBeenCalledTimes(1);
  });

});
