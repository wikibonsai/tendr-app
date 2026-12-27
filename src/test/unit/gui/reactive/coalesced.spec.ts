import { describe, it, expect, vi } from 'vitest';
import { createCoalesced } from '$lib/gui/reactive/coalesced';
import type { Coalesced } from '$lib/gui/reactive/coalesced';

/** a run the spec ends by hand: `starts` counts the runs begun, `end()` settles the oldest open one */
function manualRun(): { run: () => Promise<void>; starts: () => number; open: () => number; end: (err?: Error) => void } {
  const pending: { resolve: () => void; reject: (err: Error) => void }[] = [];
  let started: number = 0;
  return {
    run: (): Promise<void> => new Promise<void>((resolve: () => void, reject: (err: Error) => void): void => {
      started++;
      pending.push({ resolve, reject });
    }),
    starts: (): number => started,
    open: (): number => pending.length,
    end: (err?: Error): void => {
      const next: { resolve: () => void; reject: (err: Error) => void } | undefined = pending.shift();
      if (!next) throw new Error('no run is open');
      if (err) next.reject(err); else next.resolve();
    },
  };
}

describe('createCoalesced', () => {

  it('happy path: a request while idle runs once', async () => {
    const m = manualRun();
    const c: Coalesced = createCoalesced(m.run);
    const done: Promise<void> = c.request();
    expect(m.starts()).toBe(1);
    m.end();
    await done;
    expect(m.starts()).toBe(1);
  });

  it('happy path: requests during a run fold into one more run after it', async () => {
    const m = manualRun();
    const c: Coalesced = createCoalesced(m.run);
    void c.request();
    const second: Promise<void> = c.request();
    const third: Promise<void> = c.request();
    expect(m.starts()).toBe(1);
    m.end();
    await vi.waitFor((): void => { expect(m.starts()).toBe(2); });
    m.end();
    await Promise.all([second, third]);
    expect(m.starts()).toBe(2);
  });

  it('edge: never two runs at once', async () => {
    const m = manualRun();
    const c: Coalesced = createCoalesced(m.run);
    void c.request();
    void c.request();
    expect(m.open()).toBe(1);
    m.end();
    await vi.waitFor((): void => { expect(m.starts()).toBe(2); });
    expect(m.open()).toBe(1);
    void c.request();
    expect(m.open()).toBe(1);
  });

  it('edge: a request after the runs settle starts a fresh run', async () => {
    const m = manualRun();
    const c: Coalesced = createCoalesced(m.run);
    const first: Promise<void> = c.request();
    m.end();
    await first;
    void c.request();
    expect(m.starts()).toBe(2);
  });

  it('error: a run that rejects rejects its request, and the folded run still goes', async () => {
    const m = manualRun();
    const c: Coalesced = createCoalesced(m.run);
    const first: Promise<void> = c.request();
    const second: Promise<void> = c.request();
    m.end(new Error('list failed'));
    await expect(first).rejects.toThrow('list failed');
    await vi.waitFor((): void => { expect(m.starts()).toBe(2); });
    m.end();
    await second;
  });

});
