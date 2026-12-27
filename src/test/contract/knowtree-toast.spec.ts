/**
 * the knowtree build failed toast in the view: a tree build that fails raises one toast in the
 * shared stack; clicking it brings the knowtree tab forward and opens the badge's popover with
 * the error. A build that lands with warnings raises none: the badge counts them. A refused
 * index raises no knowtree toast, since the refused index toast already stands: the knowtree
 * body says so and its "Show in file tree" button brings the file tree forward with its log.
 *
 * The rig (fixtures/knowtree-rig.ts) is Knowtree.svelte over a real synth on the harness's in-mem
 * vault, with the toast bridged to the synth's index changes as the app's init wires it
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';

import { configureRoot, pause, rig, setupRig, teardownRig } from './fixtures/knowtree-rig';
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

/** over-indent a branch so the next build fails, and let it land */
async function breakBranch(r: Rig): Promise<void> {
  await r.vault.synth.file.update(
    I_NOTES,
    '- [[alpha]]\n'
  + '    - [[gamma]]\n',
  );
  await pause();
}

/** the file tree tab is the active item of its pane */
function fileTreeActive(r: Rig): boolean {
  const node: MultiplexNode | null = r.multiplex.findFirstNodeWithViewType('FileTree');
  const itemId: string | undefined = node?.itemIds?.find((id: string): boolean => r.multiplex.getItemType(id) === 'FileTree');
  return node !== null && itemId !== undefined && node.activeItemId === itemId;
}

beforeEach(setupRig);

afterEach(teardownRig);

describe('a failed tree build raises the knowtree build failed toast, which opens the knowtree log', () => {

  // happy path

  it('happy path: a failed build raises the toast with the error\'s headline, and its click brings the knowtree forward with the popover open', async () => {
    const r: Rig = await rig(SEED);
    expect(r.knowtreeToast()).toBeUndefined();
    const other: MultiplexNode = r.multiplex.findFirstNodeWithViewType('Knowtree') as MultiplexNode;
    r.multiplex.addItem(other.id, 'other-tab', 'Search', 'Search');   // another tab takes the pane
    expect(r.knowtreeActive()).toBe(false);

    await breakBranch(r);

    expect(r.knowtreeToast()).toEqual(expect.objectContaining({
      title: 'knowtree build failed',
      message: 'improper indentation found: see the knowtree',
    }));
    expect(r.popover()).toBeNull();

    await r.clickToast();

    expect(r.knowtreeActive()).toBe(true);
    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );
    r.destroy();
  });

  // edge case

  it('edge case: clicking the toast over the open popover leaves it open', async () => {
    const r: Rig = await rig(SEED);
    await breakBranch(r);
    r.clickBadge();
    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );

    await r.clickToast();

    expect(r.popover()).toBe(
      'tree: improper indentation found:\n'
    + '\n'
    + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n',
    );
    r.destroy();
  });

  it('edge case: a clean build after a failed one clears the toast', async () => {
    const r: Rig = await rig(SEED);
    await breakBranch(r);
    expect(r.knowtreeToast()).toBeDefined();

    await r.vault.synth.file.update(
      I_NOTES,
      '- [[alpha]]\n'
    + '- [[gamma]]\n',
    );
    await pause();

    expect(r.knowtreeToast()).toBeUndefined();
    expect(r.badge()).toBeNull();
    r.destroy();
  });

  // warning

  it('warning: a build that lands with warnings raises no toast; the badge counts them', async () => {
    const r: Rig = await rig(SEED);

    await r.vault.synth.file.update('/vault/tree/index/i.root.md', '- [[beta]]\n');
    await pause();

    expect(r.knowtreeToast()).toBeUndefined();
    expect(r.badge()).toEqual({ kind: 'warn', count: 1, label: '1 warning: open the knowtree log' });
    r.destroy();
  });

  // error

  it('error: a refused index raises no knowtree toast; the body points to the file tree, and its button brings the file tree forward with its log', async () => {
    const r: Rig = await rig({ ...SEED, '/vault/notes/alpha.md': '# Alpha again\n' });
    const other: MultiplexNode = r.multiplex.findFirstNodeWithViewType('FileTree') as MultiplexNode;
    r.multiplex.addItem(other.id, 'other-tab', 'Search', 'Search');   // another tab takes the pane
    expect(fileTreeActive(r)).toBe(false);

    expect(r.knowtreeToast()).toBeUndefined();
    expect(r.root()).toBeNull();
    expect(r.badge()).toBeNull();
    expect(r.body()).toBe('the index is refused: see the file tree');
    expect(r.showInFileTree()).toBe(true);

    r.clickShowInFileTree();

    expect(fileTreeActive(r)).toBe(true);
    expect(get(r.indexLogReveal)).toBe(true);
    r.destroy();
  });

  it('error: a cold build with a missing root raises the toast, whose click brings the knowtree forward to the error body', async () => {
    const r: Rig = await rig({
      '/vault/tree/index/i.notes.md': '- [[alpha]]\n',
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n',
      '/vault/alpha.md': '# Alpha\n',
    });
    const other: MultiplexNode = r.multiplex.findFirstNodeWithViewType('Knowtree') as MultiplexNode;
    r.multiplex.addItem(other.id, 'other-tab', 'Search', 'Search');

    expect(r.knowtreeToast()).toEqual(expect.objectContaining({
      title: 'knowtree build failed',
      message: 'knowtree root "i.root" not found: see the knowtree',
    }));

    await r.clickToast();

    expect(r.knowtreeActive()).toBe(true);
    expect(r.badge()).toBeNull();
    expect(r.body()).toBe(
      'tree: knowtree root "i.root" not found: no index file has that name. '
    + 'Set [knowtree] root in config.toml to an existing index file.',
    );
    r.destroy();
  });

  it('error: the toast click that lands on the error body is taken, so the tree that builds next opens its badge closed', async () => {
    const r: Rig = await rig({
      '/vault/tree/index/i.notes.md': '- [[alpha]]\n',
      '/vault/tree/index/i.bonsai.md': '- [[i.notes]]\n',
      '/vault/alpha.md': '# Alpha\n',
    });
    await r.clickToast();
    expect(r.badge()).toBeNull();

    await configureRoot(r.vault, 'i.notes');
    await pause();

    expect(r.badge()).toEqual({ kind: 'warn', count: 1, label: '1 warning: open the knowtree log' });
    expect(r.popover()).toBeNull();
    r.destroy();
  });

});
