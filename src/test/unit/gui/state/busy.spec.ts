import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import { createBusy } from '$lib/gui/state/busy';
import type { Busy } from '$lib/gui/state/busy';

/** an op the spec ends by hand */
function manualOp<T>(): { op: () => Promise<T>; end: (value: T) => void; fail: (err: Error) => void } {
  let resolve: (value: T) => void = (): void => {};
  let reject: (err: Error) => void = (): void => {};
  const pending: Promise<T> = new Promise<T>((res: (value: T) => void, rej: (err: Error) => void): void => {
    resolve = res;
    reject = rej;
  });
  return { op: (): Promise<T> => pending, end: (value: T): void => resolve(value), fail: (err: Error): void => reject(err) };
}

describe('createBusy', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('happy path: an op that ends before the delay never shows its label', async () => {
    const busy: Busy = createBusy(300);
    const m = manualOp<void>();
    const done: Promise<void> = busy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(299);
    expect(get(busy.label)).toBeNull();
    m.end();
    await done;
    await vi.advanceTimersByTimeAsync(10);
    expect(get(busy.label)).toBeNull();
  });

  it('happy path: an op still running at the delay shows its label, which clears when it ends', async () => {
    const busy: Busy = createBusy(300);
    const m = manualOp<void>();
    const done: Promise<void> = busy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(300);
    expect(get(busy.label)).toBe('renaming…');
    m.end();
    await done;
    expect(get(busy.label)).toBeNull();
  });

  it('happy path: run settles with the op\'s value', async () => {
    const busy: Busy = createBusy(300);
    const m = manualOp<string>();
    const done: Promise<string> = busy.run('renaming…', m.op);
    m.end('renamed');
    expect(await done).toBe('renamed');
  });

  it('happy path: the delay defaults to 300 ms', async () => {
    const busy: Busy = createBusy();
    const m = manualOp<void>();
    void busy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(299);
    expect(get(busy.label)).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(get(busy.label)).toBe('renaming…');
  });

  it('edge case: overlapping ops show the newest label; the older shows again when the newest ends', async () => {
    const busy: Busy = createBusy(300);
    const first = manualOp<void>();
    const second = manualOp<void>();
    const firstDone: Promise<void> = busy.run('renaming…', first.op);
    await vi.advanceTimersByTimeAsync(100);
    const secondDone: Promise<void> = busy.run('moving…', second.op);
    await vi.advanceTimersByTimeAsync(200);
    expect(get(busy.label)).toBe('renaming…');
    await vi.advanceTimersByTimeAsync(100);
    expect(get(busy.label)).toBe('moving…');
    second.end();
    await secondDone;
    expect(get(busy.label)).toBe('renaming…');
    first.end();
    await firstDone;
    expect(get(busy.label)).toBeNull();
  });

  it('error: an op that throws clears its label and run rethrows', async () => {
    const busy: Busy = createBusy(300);
    const m = manualOp<void>();
    const done: Promise<void> = busy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(300);
    expect(get(busy.label)).toBe('renaming…');
    m.fail(new Error('EACCES: permission denied'));
    await expect(done).rejects.toThrow('EACCES: permission denied');
    expect(get(busy.label)).toBeNull();
  });

  it('error: an op that throws before the delay never shows its label', async () => {
    const busy: Busy = createBusy(300);
    await expect(busy.run('renaming…', async (): Promise<void> => { throw new Error('EEXIST: file exists'); }))
      .rejects.toThrow('EEXIST: file exists');
    await vi.advanceTimersByTimeAsync(300);
    expect(get(busy.label)).toBeNull();
  });

});
