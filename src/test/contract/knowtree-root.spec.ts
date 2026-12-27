/**
 * the knowtree root in the view: `[knowtree] root` in config.toml (default `i.root`) names the
 * index file the tree grows from. A root that names no index file shows its error: as the
 * error badge on the root row over the last good tree, whose popover holds the message, or as
 * the view body when no tree stands; no tree grows from another index file. A config change
 * to the root rebuilds the tree from the notes in memory, with no scan: the loader shows in
 * the toolbar over the stale tree until the new tree lands, and a failed rebuild clears the
 * loader and shows the error badge over the last good tree.
 *
 * The rig (fixtures/knowtree-rig.ts) is Knowtree.svelte over a real synth on the harness's in-mem
 * vault, composed with the app's tree settle window, with fake timers standing in for the clock:
 * a case waits out the quiet window for a change's build to land
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import type { VaultHandle } from '../feat/harness';
import { configureRoot, pause, rig, settle, setupRig, teardownRig } from './fixtures/knowtree-rig';
import type { Rig } from './fixtures/knowtree-rig';

// the child index seeds before the root, so a build that took any index file would take it
const SEED: Record<string, string> = {
  '/vault/tree/index/i.notes.md': '- [[alpha]]\n',
  '/vault/tree/index/i.root.md': '- [[i.notes]]\n'
                               + '- [[beta]]\n',
  '/vault/alpha.md': '# Alpha\n',
  '/vault/beta.md': '# Beta\n',
};

/** move the file's bytes on disk behind the app, as Finder or git mv does */
function renameOnDisk(v: VaultHandle, from: string, to: string): void {
  v.files.set(to, v.files.get(from) as string);
  v.files.delete(from);
}

beforeEach(setupRig);

afterEach(teardownRig);

describe('the knowtree view grows from the configured root, and shows a missing one as an error', () => {

  // happy path

  it('happy path: a config change to another index file shows the loader over the stale tree, then the tree from the new root', async () => {
    const r: Rig = await rig({
      ...SEED,
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n'
                                     + '- [[gamma]]\n',
      '/vault/gamma.md': '# Gamma\n',
    });
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

    await configureRoot(r.vault, 'i.bonsai');
    await settle();

    expect(r.vault.caudex.isReady()).toBe(true);
    expect(r.loader()).toBe(true);
    expect(r.fullLoader()).toBe(false);
    expect(r.badge()).toBeNull();
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

    await pause();

    expect(r.loader()).toBe(false);
    expect(r.root()).toBe('i.bonsai');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'gamma']);
    expect(r.badge()).toEqual({ kind: 'warn', count: 1, label: '1 warning: open the knowtree log' });
    r.clickBadge();
    expect(r.popover()).toBe(
      'orphaned branch file; re-declares 1 tree name:\n'
    + '\n'
    + '- i.root\n',
    );
    r.destroy();
  });

  // edge

  it(
    'edge case: a root renamed outside the app shows the missing root error over the last good tree, never a child root; '
    + 'naming the new file in the config grows the whole tree and clears the badge',
    async () => {
      const r: Rig = await rig(SEED);
      expect(r.badge()).toBeNull();

      renameOnDisk(r.vault, '/vault/tree/index/i.root.md', '/vault/tree/index/i.bonsai.md');
      await r.vault.synth.file.handleExternalChanges([
        { type: 'modify', path: '/vault/tree/index/i.root.md' },
        { type: 'modify', path: '/vault/tree/index/i.bonsai.md' },
      ]);
      await pause();

      expect(r.badge()).toEqual({ kind: 'error', count: null, label: 'the knowtree build failed: open the knowtree log' });
      r.clickBadge();
      expect(r.popover()).toBe(
        'tree: knowtree root "i.root" not found: no index file has that name. '
      + 'Set [knowtree] root in config.toml to an existing index file.',
      );
      expect(r.root()).toBe('i.root');
      expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

      await configureRoot(r.vault, 'i.bonsai');
      await pause();

      expect(r.fullLoader()).toBe(false);
      expect(r.root()).toBe('i.bonsai');
      expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
      expect(r.badge()).toBeNull();
      expect(r.popover()).toBeNull();
      r.destroy();
    },
  );

  // warning

  it('warning: an index file the tree never links reaches the knowtree log as an orphan, counted on the badge', async () => {
    const r: Rig = await rig({ ...SEED, '/vault/tree/index/i.lost.md': '- [[gamma]]\n' });

    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
    expect(r.badge()).toEqual({ kind: 'warn', count: 1, label: '1 warning: open the knowtree log' });
    expect(r.popover()).toBeNull();
    r.clickBadge();
    expect(r.popover()).toBe(
      'orphaned branch file:\n'
    + '\n'
    + '- i.lost\n',
    );
    r.destroy();
  });

  // error

  it('error: a cold build with no index file named as the root shows the missing root error as the view body, and no tree', async () => {
    const r: Rig = await rig({
      '/vault/tree/index/i.notes.md': '- [[alpha]]\n',
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n',
      '/vault/alpha.md': '# Alpha\n',
    });

    expect(r.fullLoader()).toBe(false);
    expect(r.root()).toBeNull();
    expect(r.rows()).toEqual([]);
    expect(r.badge()).toBeNull();
    expect(r.body()).toBe(
      'tree: knowtree root "i.root" not found: no index file has that name. '
    + 'Set [knowtree] root in config.toml to an existing index file.',
    );
    expect(r.showInFileTree()).toBe(false);
    r.destroy();
  });

  it('error: renaming the root in the app shows the missing root error over the last good tree', async () => {
    const r: Rig = await rig(SEED);

    await r.vault.synth.cmd.rename('i.root', 'i.bonsai');
    await pause();

    expect(r.badge()?.kind).toBe('error');
    r.clickBadge();
    expect(r.popover()).toBe(
      'tree: knowtree root "i.root" not found: no index file has that name. '
    + 'Set [knowtree] root in config.toml to an existing index file.',
    );
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
    r.destroy();
  });

  it('error: a failed rebuild after a config change clears the loader and shows its error over the last good tree', async () => {
    const r: Rig = await rig({
      ...SEED,
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n'
                                     + '    - [[beta]]\n',
    });

    await configureRoot(r.vault, 'i.bonsai');
    await settle();
    expect(r.vault.caudex.isReady()).toBe(true);
    expect(r.loader()).toBe(true);

    await pause();

    expect(r.loader()).toBe(false);
    expect(r.badge()).toEqual({ kind: 'error', count: null, label: 'the knowtree build failed: open the knowtree log' });
    r.clickBadge();
    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.bonsai" Line 2 (over-indented): "    - [[beta]]"\n',
    );
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
    r.destroy();
  });

});
