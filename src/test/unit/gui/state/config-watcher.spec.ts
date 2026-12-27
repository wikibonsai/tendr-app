/**
 * tests for createConfigWatcher — the vault-config live-reload poller behind
 * routes/+page.svelte. It stats a set of config files each tick and fires
 * onChange(vault) when any watched file's mtime moves off its baseline.
 *
 * start()/stop() are thin setInterval wrappers (untested — trivial); the behavior
 * lives in prime()/check(), driven here against a fake fs with no real timers
 */
import { describe, it, expect, vi } from 'vitest';
import { createConfigWatcher } from '$lib/gui/state/config-watcher';

/**
 * a fake vault fs: mtime per filename (absent = file does not exist). `statErr`
 * names files whose stat() should throw (to exercise the swallow-and-continue path)
 */
function fakeDeps(
  opts: {
    vault?: string;
    files?: string[];
    mtimes: Record<string, number | undefined>;
    statErr?: Set<string>;
  },
) {
  const files = opts.files ?? ['config.toml', 't.doc.toml', 't.attr.toml'];
  const onChange = vi.fn<(vault: string) => void>();
  const mtimes = opts.mtimes;
  const statErr = opts.statErr ?? new Set<string>();
  const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
  const deps = {
    files,
    getVault: () => (opts.vault ?? '/vault'),
    join: async (vault: string, name: string): Promise<string> => `${vault}/${name}`,
    exists: async (p: string): Promise<boolean> => mtimes[nameOf(p)] !== undefined,
    stat: async (p: string): Promise<{ mtime: number }> => {
      const nm = nameOf(p);
      if (statErr.has(nm)) throw new Error('stat failed');
      return { mtime: mtimes[nm]! };
    },
    onChange,
  };
  return { deps, onChange, mtimes };
}

describe('createConfigWatcher', () => {

  it('prime() records the baseline and never fires onChange', async () => {
    const { deps, onChange } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 } });
    const w = createConfigWatcher(deps);
    await expect(w.prime()).resolves.toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('check() does not fire when nothing changed since prime', async () => {
    const { deps, onChange } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 } });
    const w = createConfigWatcher(deps);
    await w.prime();
    await expect(w.check()).resolves.toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('check() fires onChange(vault) once when a watched file mtime moves', async () => {
    const { deps, onChange, mtimes } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 } });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['t.doc.toml'] = 2;
    await expect(w.check()).resolves.toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('/vault');
  });

  it('re-baselines after firing — the same change does not fire twice', async () => {
    const { deps, onChange, mtimes } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 } });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['config.toml'] = 5;
    await w.check();                                  // fires
    await expect(w.check()).resolves.toBe(false);     // same mtime now baselined → no re-fire
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('multiple files changing in one tick still fire a single onChange', async () => {
    const { deps, onChange, mtimes } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 } });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['config.toml'] = 2;
    mtimes['t.attr.toml'] = 2;
    await expect(w.check()).resolves.toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('an empty vault short-circuits — no stat, no fire', async () => {
    const { deps, onChange } = fakeDeps({ vault: '', mtimes: { 'config.toml': 1 } });
    const statSpy = vi.spyOn(deps, 'stat');
    const w = createConfigWatcher(deps);
    await expect(w.check()).resolves.toBe(false);
    expect(statSpy).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a file absent at prime does NOT fire merely by appearing — only a later modification does', async () => {
    const { deps, onChange, mtimes } = fakeDeps({ mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': undefined } });
    const w = createConfigWatcher(deps);
    await w.prime();                 // t.attr.toml absent → no baseline
    mtimes['t.attr.toml'] = 1;       // it appears
    await expect(w.check()).resolves.toBe(false);   // appearance alone is not a change
    expect(onChange).not.toHaveBeenCalled();
    mtimes['t.attr.toml'] = 2;       // now it's modified
    await expect(w.check()).resolves.toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('a stat that throws is swallowed and does not block the other files', async () => {
    const { deps, onChange, mtimes } = fakeDeps({
      mtimes: { 'config.toml': 1, 't.doc.toml': 1, 't.attr.toml': 1 },
      statErr: new Set(['config.toml']),
    });
    const w = createConfigWatcher(deps);
    await w.prime();
    mtimes['t.doc.toml'] = 9;        // a healthy file still changes
    await expect(w.check()).resolves.toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

});
