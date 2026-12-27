import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { Mock } from 'vitest';
import { setupVault, type VaultHandle } from '../../../../../feat/harness';
import { createKnowtreeCommands, type KnowtreeCommands } from '$lib/gui/tools/tree/know/commands';
import { createKnowtreeState, type KnowtreeState } from '$lib/gui/tools/tree/know/state';
import type { kernel } from '@wikibonsai/synth-core';

/**
 * a create on the knowledge tree writes a link and no file, so "taken" here means the name is
 * already in the TREE. These run the REAL commands over a real vault: the point is what
 * lands in the index, so nothing that decides it is mocked
 */

const INDEX: string = '/vault/tree/index/i.root.md';
const OUTLINE: string = '- [[foo]]\n'
                      + '  - [[kid]]\n'
                      + '- [[bar]]\n';

interface Harness {
  cmds: KnowtreeCommands;
  treeState: KnowtreeState;
  ask: Mock<(req: unknown) => Promise<string>>;
  open: Mock<(name: string) => void>;
  content(): string | undefined;
  create(value: string, target?: string | null, mode?: 'leaf' | 'branch'): Promise<void>;
}

/** `known`: names the tree view still shows that the index has lost */
async function setup(choice: string = 'abort', preset: string = 'ask', known: string[] = []): Promise<Harness> {
  const v: VaultHandle = await setupVault({
    seed: {
      [INDEX]: OUTLINE,
      '/vault/foo.md': '# foo\n',
      '/vault/kid.md': '# kid\n',
      '/vault/bar.md': '# bar\n',
      '/vault/stray.md': '# stray\n',
    },
  });
  // getTree is sync: hold the tree and re-read it before each create, as the view's effect does
  let tree: kernel.CmdReturns<'tree'> = await v.synth.cmd.tree();
  const liveTree = (): kernel.CmdReturns<'tree'> => tree;
  const treeState: KnowtreeState = createKnowtreeState({ initialCollapsed: [], hideHover: (): void => {} });
  const ask: Mock<(req: unknown) => Promise<string>> = vi.fn(async (): Promise<string> => choice);
  const open: Mock<(name: string) => void> = vi.fn();
  const cmds: KnowtreeCommands = createKnowtreeCommands({
    treeState,
    getTree: liveTree,
    confirm: { ask, nameConflictDefault: (): string => preset },
    navigate: { openByFilename: open, openFilePath: vi.fn() },
    cmd: { ...v.synth.cmd, rename: vi.fn() },
    createDoc: (filename: string) => v.fileOps.createDoc(filename),
    overwriteOccupant: vi.fn(),
    replaced: vi.fn(),
    isKnownNode: (n: string): boolean => known.includes(n) || liveTree().nodes.some((node: { name: string }): boolean => node.name === n),
    getActiveFilename: () => '',
    fail: vi.fn(),
  });
  return {
    cmds, treeState, ask, open,
    content: (): string | undefined => v.files.get(INDEX),
    create: async (value: string, target: string | null = null, mode: 'leaf' | 'branch' = 'leaf'): Promise<void> => {
      tree = await v.synth.cmd.tree();
      treeState.startCreate(mode, target);
      treeState.createValue.set(value);
      await cmds.commitCreate();
    },
  };
}

function entries(text: string | undefined, name: string): number {
  return (text ?? '').split(`[[${name}]]`).length - 1;
}

describe('knowledge tree create: a name already in the tree', () => {

  let h: Harness;

  beforeEach(async () => { h = await setup(); });

  it('asks instead of writing a second entry', async () => {
    await h.create('foo');
    expect(h.ask).toHaveBeenCalledOnce();
    expect(h.content()).toBe(OUTLINE);
  });

  it('the dialog speaks of the tree, not of a file', async () => {
    await h.create('foo');
    expect((h.ask.mock.calls[0][0] as { message: string }).message).toContain('already in the tree');
  });

  it('normalizes before it checks, as the write would', async () => {
    await h.create('  FOO ');
    expect(h.content()).toBe(OUTLINE);
  });

  it('abort leaves the index alone', async () => {
    await h.create('foo', 'bar');
    expect(h.content()).toBe(OUTLINE);
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

  it('open opens the existing note', async () => {
    h = await setup('open');
    await h.create('foo');
    expect(h.open).toHaveBeenCalledWith('foo', expect.anything());
    expect(h.content()).toBe(OUTLINE);
  });

  it('alter reopens the input with the typed name, same target', async () => {
    h = await setup('alter');
    await h.create('foo', 'bar');
    expect(get(h.treeState.createValue)).toBe('foo');
    expect(get(h.treeState.createTarget)).toBe('bar');
    expect(h.content()).toBe(OUTLINE);
  });

  it('overwrite moves the entry here, with its children, and no second entry', async () => {
    h = await setup('overwrite');
    await h.create('foo', 'bar');
    expect(entries(h.content(), 'foo')).toBe(1);
    expect(entries(h.content(), 'kid')).toBe(1);
    expect(h.content()).toMatch(/- \[\[bar\]\]\n\s+- \[\[foo\]\]\n\s+- \[\[kid\]\]/);
  });

  it('overwrite with nothing selected moves it under the root, with its children', async () => {
    h = await setup('overwrite');
    await h.create('foo');
    expect(h.content()).toBe(
      '- [[bar]]\n'
    + '- [[foo]]\n'
    + '  - [[kid]]\n',
    );
  });

  it('overwrite of a name that lost its bullet places it, under a target', async () => {
    h = await setup('overwrite', 'ask', ['stray']);
    await h.create('stray', 'bar');
    expect(h.content()).toBe(
      '- [[foo]]\n'
    + '  - [[kid]]\n'
    + '- [[bar]]\n'
    + '  - [[stray]]\n',
    );
  });

  it('overwrite of a name that lost its bullet places it, under the root', async () => {
    h = await setup('overwrite', 'ask', ['stray']);
    await h.create('stray');
    expect(entries(h.content(), 'stray')).toBe(1);
  });

  it('overwrite onto itself moves nothing and says why', async () => {
    h = await setup('overwrite');
    await h.create('foo', 'foo');
    expect(h.content()).toBe(OUTLINE);
    expect(get(h.treeState.refusedHint)?.text).toContain('under itself');
  });

  it('overwrite under its own child moves nothing and says why', async () => {
    h = await setup('overwrite');
    await h.create('foo', 'kid');
    expect(h.content()).toBe(OUTLINE);
    expect(get(h.treeState.refusedHint)?.text).toContain('under itself');
  });

  it('overwrite of the root moves nothing and says why', async () => {
    h = await setup('overwrite');
    await h.create('i.root', 'foo');
    expect(h.content()).toBe(OUTLINE);
    expect(get(h.treeState.refusedHint)?.text).toContain('under itself');
  });

  it('the "pick another name" setting skips the dialog and shows the pill', async () => {
    h = await setup('abort', 'alter');
    await h.create('foo');
    expect(h.ask).not.toHaveBeenCalled();
    expect(get(h.treeState.nameHint)).toBe('name exists, try another');
    expect(get(h.treeState.createValue)).toBe('foo');
  });

  it('the abort setting skips the dialog and flashes why', async () => {
    h = await setup('open', 'abort');
    await h.create('foo');
    expect(h.ask).not.toHaveBeenCalled();
    expect(get(h.treeState.refusedHint)?.text).toBe('name exists, not created');
    expect(h.content()).toBe(OUTLINE);
  });

  it('a branch name is checked with its prefix', async () => {
    h = await setup();
    await h.create('root', null, 'branch');
    expect(h.ask).toHaveBeenCalledOnce();
  });

});

describe('knowledge tree create: names that are not taken', () => {

  it('a new name is linked, with no dialog', async () => {
    const h: Harness = await setup();
    await h.create('baz');
    expect(h.ask).not.toHaveBeenCalled();
    expect(entries(h.content(), 'baz')).toBe(1);
  });

  it('a note that is not in the tree is just linked: that is how a note joins the tree', async () => {
    const h: Harness = await setup();
    await h.create('existing-note', 'bar');
    expect(h.ask).not.toHaveBeenCalled();
    expect(entries(h.content(), 'existing-note')).toBe(1);
  });

});
