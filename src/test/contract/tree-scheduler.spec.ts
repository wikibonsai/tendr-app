/**
 * the tree scheduler in the view: with `treeSettle` (compose's opt), a tree-affecting change
 * marks the tree pending, and the build runs once the changes pause. Meanwhile the knowtree keeps
 * the current tree and shows the loader in its toolbar; the full size sprout loader stays for cold
 * builds only. The build landing clears the loader, with the new tree or with its error behind the
 * error badge on the root row, in the loader's spot. A failed build keeps the last good tree and
 * shows the error badge until a build lands clean; clicking the badge opens the popover with the
 * error text. A build that lands with warnings shows the warn badge, counting them.
 *
 * The rig (fixtures/knowtree-rig.ts) is Knowtree.svelte over a real synth on the harness's in-mem
 * vault, composed with the app's tree settle window, with fake timers standing in for the clock
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { configureRoot, pause, rig, settle, setupRig, teardownRig } from './fixtures/knowtree-rig';
import type { Rig } from './fixtures/knowtree-rig';

const I_NOTES: string = '/vault/tree/index/i.notes.md';

const SEED: Record<string, string> = {
  '/vault/tree/index/i.root.md': '- [[i.notes]]\n'
                               + '- [[beta]]\n',
  [I_NOTES]: '- [[alpha]]\n',
  '/vault/alpha.md': '# Alpha\n',
  '/vault/beta.md': '# Beta\n',
  '/vault/gamma.md': '# Gamma\n',
};

beforeEach(setupRig);

afterEach(teardownRig);

describe('the knowtree view shows a pending tree build with the loader over the current tree', () => {

  // happy path

  it('happy path: a branch edit shows the loader over the current tree, then the new tree, then no loader', async () => {
    const r: Rig = await rig(SEED);
    expect(r.loader()).toBe(false);
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '- [[gamma]]\n',
    );
    await settle();

    expect(r.loader()).toBe(true);
    expect(r.fullLoader()).toBe(false);
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

    await pause();

    expect(r.loader()).toBe(false);
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'gamma', 'beta']);
    r.destroy();
  });

  // edge case

  it('edge case: a config change to the root shows the loader, never the full size loader, then the tree from the new root', async () => {
    const r: Rig = await rig({
      ...SEED,
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n'
                                     + '- [[gamma]]\n',
    });
    expect(r.root()).toBe('i.root');

    await configureRoot(r.vault, 'i.bonsai');
    await settle();

    expect(r.fullLoaderShown()).toBe(false);
    expect(r.loader()).toBe(true);
    expect(r.fullLoader()).toBe(false);
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);

    await pause();

    expect(r.loader()).toBe(false);
    expect(r.fullLoaderShown()).toBe(false);
    expect(r.root()).toBe('i.bonsai');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'gamma']);
    r.destroy();
  });

  // error

  it('error: a pending build that fails clears the loader and shows its error behind the error badge', async () => {
    const r: Rig = await rig(SEED);
    expect(r.badge()).toBeNull();

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await settle();
    expect(r.loader()).toBe(true);

    await pause();

    expect(r.loader()).toBe(false);
    expect(r.badge()).toEqual({
      kind: 'error',
      count: null,
      label: 'the knowtree build failed: open the knowtree log',
    });
    r.clickBadge();
    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
    r.destroy();
  });

});

describe('the knowtree toolbar shows a failed tree build with the error badge, which opens the knowtree log', () => {

  // happy path

  it('happy path: clicking the error badge opens the popover with the error', async () => {
    const r: Rig = await rig(SEED);
    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await pause();

    r.clickBadge();

    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );
    r.destroy();
  });

  // edge case

  it('edge case: clicking the badge over the open popover closes it', async () => {
    const r: Rig = await rig(SEED);
    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await pause();
    r.clickBadge();
    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );

    r.clickBadge();

    expect(r.popover()).toBeNull();
    r.destroy();
  });

  it('edge case: clicking the badge leaves the root unselected', async () => {
    const r: Rig = await rig(SEED);
    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await pause();

    r.clickBadge();

    expect(r.rootSelected()).toBe(false);
    r.destroy();
  });

  it('edge case: a branch edit after a failed build shows the loader in the warning icon\'s place', async () => {
    const r: Rig = await rig(SEED);
    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await pause();
    expect(r.failed()).toBe(true);

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '- [[gamma]]\n',
    );
    await settle();

    expect(r.loader()).toBe(true);
    expect(r.failed()).toBe(false);
    r.destroy();
  });

  it('edge case: a clean build after a failed one clears the warning icon', async () => {
    const r: Rig = await rig(SEED);
    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await pause();
    expect(r.failed()).toBe(true);

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '- [[gamma]]\n',
    );
    await pause();

    expect(r.failed()).toBe(false);
    expect(r.loader()).toBe(false);
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'gamma', 'beta']);
    r.destroy();
  });

  // warning

  it('warning: a build that lands with warnings shows the warn badge counting them, and its popover holds them', async () => {
    const r: Rig = await rig(SEED);

    await r.vault.synth.file.update('/vault/tree/index/i.root.md', '- [[beta]]\n');
    await pause();

    expect(r.failed()).toBe(false);
    expect(r.badge()).toEqual({
      kind: 'warn',
      count: 1,
      label: '1 warning: open the knowtree log',
    });
    r.clickBadge();
    expect(r.popover()).toBe(
      'orphaned branch file:\n'
    + '\n'
    + '- i.notes\n',
    );
    expect(r.rows()).toEqual(['beta']);
    r.destroy();
  });

  // error

  it('error: a failed build shows the error badge in the loader\'s spot over the last good tree', async () => {
    const r: Rig = await rig(SEED);
    expect(r.failed()).toBe(false);

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '    - [[gamma]]\n',
    );
    await settle();
    expect(r.failed()).toBe(false);

    await pause();

    expect(r.failed()).toBe(true);
    expect(r.loader()).toBe(false);
    expect(r.root()).toBe('i.root');
    expect(r.rows()).toEqual(['i.notes', 'alpha', 'beta']);
    r.destroy();
  });

});
