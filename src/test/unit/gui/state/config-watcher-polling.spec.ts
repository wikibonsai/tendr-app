/**
 * createConfigWatcher — polling tier. Sibling config-watcher.spec.ts pins the
 * prime()/check() baseline semantics against a fake fs; this file pins the
 * setInterval wrappers (start/stop), the remaining per-file failure seams
 * (join / exists throwing, not just stat), and how an onChange failure travels
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { createConfigWatcher, type ConfigWatcherDeps } from '$lib/gui/state/config-watcher';
import { logged } from '../../fixtures/logged';

// the deps with onChange as a spy, so a spec can read its calls or swap in a failing one
interface FakeConfigWatcherDeps extends ConfigWatcherDeps {
  onChange: Mock<(vault: string) => void | Promise<void>>;
}

function fakeDeps(mtimes: Record<string, number>, over: Partial<FakeConfigWatcherDeps> = {}): FakeConfigWatcherDeps {
  const onChange: FakeConfigWatcherDeps['onChange'] = vi.fn<(vault: string) => void | Promise<void>>();
  const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
  return {
    files: Object.keys(mtimes),
    getVault: () => '/vault',
    join: async (vault: string, name: string): Promise<string> => `${vault}/${name}`,
    exists: async (): Promise<boolean> => true,
    stat: async (p: string): Promise<{ mtime: number }> => ({ mtime: mtimes[nameOf(p)] }),
    onChange,
    ...over,
  };
}

describe('createConfigWatcher — start()/stop() polling', () => {

  afterEach(() => vi.useRealTimers());

  it('start() primes, then a tick after intervalMs picks up a change', async () => {
    vi.useFakeTimers();
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const deps = fakeDeps(mtimes, { intervalMs: 100 });
    const w = createConfigWatcher(deps);

    await w.start();                           // primes the baseline
    expect(deps.onChange).not.toHaveBeenCalled();

    mtimes['config.toml'] = 2;
    await vi.advanceTimersByTimeAsync(100);    // one tick
    expect(deps.onChange).toHaveBeenCalledTimes(1);
    expect(deps.onChange).toHaveBeenCalledWith('/vault');
    w.stop();
  });

  it('stop() halts polling — later changes never fire', async () => {
    vi.useFakeTimers();
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const deps = fakeDeps(mtimes, { intervalMs: 100 });
    const w = createConfigWatcher(deps);

    await w.start();
    w.stop();
    mtimes['config.toml'] = 2;
    await vi.advanceTimersByTimeAsync(1000);
    expect(deps.onChange).not.toHaveBeenCalled();
  });

  it('stop() before start() is safe (no-op)', () => {
    const w = createConfigWatcher(fakeDeps({ 'config.toml': 1 }));
    expect(() => w.stop()).not.toThrow();
  });

});

describe('createConfigWatcher — per-file failure seams', () => {

  it('an exists() that throws is swallowed per-file; healthy files still fire', async () => {
    const mtimes: Record<string, number> = { 'config.toml': 1, 't.doc.toml': 1 };
    const deps = fakeDeps(mtimes, {
      exists: async (p: string): Promise<boolean> => {
        if (p.endsWith('config.toml')) throw new Error('fs down');
        return true;
      },
    });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['t.doc.toml'] = 2;
    await expect(w.check()).resolves.toBe(true);
    expect(deps.onChange).toHaveBeenCalledTimes(1);
  });

  it('a join() that throws is swallowed per-file; healthy files still fire', async () => {
    const mtimes: Record<string, number> = { 'config.toml': 1, 't.doc.toml': 1 };
    const deps = fakeDeps(mtimes, {
      join: async (vault: string, name: string): Promise<string> => {
        if (name === 'config.toml') throw new Error('bad path');
        return `${vault}/${name}`;
      },
    });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['t.doc.toml'] = 2;
    await expect(w.check()).resolves.toBe(true);
    expect(deps.onChange).toHaveBeenCalledTimes(1);
  });

});

// an unreadable config file pauses its live reload: say so once when it starts and once
// when it ends, never once per tick (a tick runs every two seconds)
describe('createConfigWatcher — a failing file logs once per run of failures', () => {

  function flaky(mtimes: Record<string, number>, down: Set<string>, error: Error): FakeConfigWatcherDeps {
    return fakeDeps(mtimes, {
      stat: async (p: string): Promise<{ mtime: number }> => {
        const nm: string = p.slice(p.lastIndexOf('/') + 1);
        if (down.has(nm)) throw error;
        return { mtime: mtimes[nm] };
      },
    });
  }

  it('healthy files log nothing', async () => {
    const w = createConfigWatcher(fakeDeps({ 'config.toml': 1 }));
    await w.prime();
    await w.check();
    expect(logged('warn')).toEqual([]);
    expect(logged('info')).toEqual([]);
  });

  it('FAILURE: a file that keeps failing warns once, naming the file and the original error', async () => {
    const error: Error = new Error('EACCES: config.toml');
    const w = createConfigWatcher(flaky({ 'config.toml': 1 }, new Set(['config.toml']), error));
    await w.prime();
    await w.check();
    await w.check();
    expect(logged('warn')).toEqual([expect.objectContaining({
      tag: '[config-watcher]', args: ['cannot read config.toml, live reload paused for it:', error] })]);
  });

  it('EDGE: a recovery logs once, and a later failure warns again', async () => {
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const down: Set<string> = new Set(['config.toml']);
    const w = createConfigWatcher(flaky(mtimes, down, new Error('EACCES')));
    await w.prime();
    down.delete('config.toml');
    await w.check();
    await w.check();
    expect(logged('info')).toEqual([expect.objectContaining({
      tag: '[config-watcher]', args: ['config.toml is readable again, live reload resumed'] })]);
    down.add('config.toml');
    await w.check();
    expect(logged('warn')).toHaveLength(2);
  });

  it('EDGE: each failing file warns on its own', async () => {
    const w = createConfigWatcher(flaky({ 'config.toml': 1, 't.doc.toml': 1 }, new Set(['config.toml', 't.doc.toml']), new Error('EIO')));
    await w.check();
    await w.check();
    expect(logged('warn').map((e) => e.args[0])).toEqual([
      'cannot read config.toml, live reload paused for it:',
      'cannot read t.doc.toml, live reload paused for it:',
    ]);
  });

  it('EDGE: a change made while a file was failing fires once it recovers', async () => {
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const down: Set<string> = new Set();
    const deps = flaky(mtimes, down, new Error('EACCES'));
    const w = createConfigWatcher(deps);
    await w.prime();
    down.add('config.toml');
    await w.check();
    mtimes['config.toml'] = 2;
    down.delete('config.toml');
    await expect(w.check()).resolves.toBe(true);
    expect(deps.onChange).toHaveBeenCalledTimes(1);
  });

});

describe('createConfigWatcher — onChange failure', () => {

  it('check() PROPAGATES an onChange rejection (the reload failure is not swallowed)', async () => {
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const deps = fakeDeps(mtimes, {
      onChange: vi.fn(async () => { throw new Error('reload blew up'); }),
    });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['config.toml'] = 2;
    await expect(w.check()).rejects.toThrow(/reload blew up/);
  });

  // start()'s interval tick carries a reporting .catch, so a check() rejection on a
  // tick (e.g. an onChange reload failure) reaches the error log rather than detaching
  // as an unhandled rejection.
  it('start()\'s interval tick logs a check() rejection as an error', async () => {
    vi.useFakeTimers();
    const mtimes: Record<string, number> = { 'config.toml': 1 };
    const deps = fakeDeps(mtimes, {
      intervalMs: 100,
      onChange: vi.fn(async () => { throw new Error('reload blew up'); }),
    });
    const w = createConfigWatcher(deps);

    await w.start();                           // primes the baseline
    mtimes['config.toml'] = 2;                 // make the next tick fire onChange → reject
    await vi.advanceTimersByTimeAsync(100);    // one tick
    w.stop();

    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[config-watcher]', args: ['poll tick failed:', expect.any(Error)] }));
  });

});
