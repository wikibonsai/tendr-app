import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';

import type { kernel } from '@wikibonsai/synth-core';

import * as synthesis from '@wikibonsai/synth-core';

import { createKnowtreeCommands, type KnowtreeCommands } from '$lib/gui/tools/tree/know/commands';
import { createKnowtreeState, type KnowtreeState } from '$lib/gui/tools/tree/know/state';
import { NAME_TAKEN_HINT, NOT_CREATED_HINT, NOT_RENAMED_HINT } from '$lib/gui/interact/name-conflict';
import { logged } from '../../../../fixtures/logged';

// the error CLASS the conflict branch reads; a stand-in keeps the spec off the parser stack
vi.mock('@wikibonsai/synth-core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wikibonsai/synth-core')>()),
  DuplicateFilenameError: class DuplicateFilenameError extends Error {
    constructor(
      public readonly filename: string,
      public readonly existingUri: string,
      public readonly attemptedPath: string,
    ) {
      super(`duplicate: ${filename}`);
      this.name = 'DuplicateFilenameError';
    }
  },
}));

// this spec pins the command ORCHESTRATION (confirm flows, target resolution, delete
// promotion) over mocked vault commands; what lands in the index is the feat tier's
// (knowtree-commands.spec, taken-entry.spec).

function makeTree(): kernel.CmdReturns<'tree'> {
  return { root: 'i.root', nodes: [], diagnostics: [] };
}

interface Harness {
  cmds: KnowtreeCommands;
  treeState: KnowtreeState;
  confirmAsk: ReturnType<typeof vi.fn>;
  openByFilename: ReturnType<typeof vi.fn>;
  openFilePath: ReturnType<typeof vi.fn>;
  rename: ReturnType<typeof vi.fn>;
  graft: ReturnType<typeof vi.fn>;
  prune: ReturnType<typeof vi.fn>;
  createDoc: ReturnType<typeof vi.fn>;
  overwriteOccupant: ReturnType<typeof vi.fn>;
  replaced: ReturnType<typeof vi.fn>;
  read: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
  fail: ReturnType<typeof vi.fn>;
}

function setup(confirmChoice = 'cancel', conflictDefault = 'ask'): Harness {
  const treeState = createKnowtreeState({ initialCollapsed: [], hideHover: (): void => {} });
  const confirmAsk = vi.fn().mockResolvedValue(confirmChoice);
  const openByFilename = vi.fn();
  const openFilePath = vi.fn().mockResolvedValue(undefined);
  const rename = vi.fn().mockResolvedValue(undefined);
  const graft = vi.fn().mockResolvedValue(undefined);
  const prune = vi.fn().mockResolvedValue(undefined);
  const createDoc = vi.fn().mockResolvedValue({ path: '/vault/i.sub.md' });
  const overwriteOccupant = vi.fn().mockResolvedValue(true);
  const replaced = vi.fn().mockResolvedValue(undefined);
  const read = vi.fn().mockResolvedValue({ name: 'renamed', uri: '/vault/renamed.md', content: '' });
  const status = vi.fn().mockResolvedValue({ tree: { ancestors: ['i.root'], children: [], index: 'i.root' } });
  const fail = vi.fn();
  const cmds = createKnowtreeCommands({
    treeState,
    getTree: () => makeTree(),
    confirm: { ask: confirmAsk, nameConflictDefault: (): string => conflictDefault },
    navigate: { openByFilename, openFilePath },
    cmd: { rename, graft, prune, read, status },
    createDoc,
    overwriteOccupant,
    replaced,
    isKnownNode: (n) => ['foo', 'i.sub', 'i.root'].includes(n),
    getActiveFilename: () => '',
    fail,
  });
  return { cmds, treeState, confirmAsk, openByFilename, openFilePath, rename, graft, prune, createDoc, overwriteOccupant, replaced, read, status, fail };
}

const DUP = (): synthesis.DuplicateFilenameError =>
  new synthesis.DuplicateFilenameError('i.sub', '/elsewhere/i.sub.md', '/vault/i.sub.md');
const MISSING = (): synthesis.MissingIndexError => new synthesis.MissingIndexError('i.sub');

/** type a name into the open create input */
function type(h: Harness, value: string): void {
  h.treeState.createValue.set(value);
}

describe('removeFromTree', () => {

  it('prunes the node on confirm (promoting children, no file delete)', async () => {
    const h = setup('remove');
    await h.cmds.removeFromTree('foo');
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ type: 'tree-remove' }));
    expect(h.prune).toHaveBeenCalledTimes(1);
    expect(h.prune).toHaveBeenCalledWith('foo', { single: true });
  });

  it('does nothing when cancelled', async () => {
    const h = setup('cancel');
    await h.cmds.removeFromTree('foo');
    expect(h.prune).not.toHaveBeenCalled();
  });

  it('removes the whole selection when the node is part of it', async () => {
    const h = setup('remove');
    h.treeState.selected.set(new Set(['foo', 'i.sub']));
    await h.cmds.removeFromTree('foo');
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('2 nodes') }));
    expect(h.prune).toHaveBeenNthCalledWith(1, 'foo', { single: true });
    expect(h.prune).toHaveBeenNthCalledWith(2, 'i.sub', { single: true });
  });

  it('FAILURE: a refused prune tells the user, with the original error, and later items are left alone', async () => {
    const h = setup('remove');
    const error: Error = new Error('prune: no file named "foo"');
    h.treeState.selected.set(new Set(['foo', 'i.sub']));
    h.prune.mockRejectedValueOnce(error);
    await h.cmds.removeFromTree('foo');
    expect(h.fail).toHaveBeenCalledExactlyOnceWith('Could not remove "foo"', error);
    expect(h.prune).toHaveBeenCalledTimes(1);
    expect(get(h.treeState.selected)).toEqual(new Set(['foo', 'i.sub']));
  });

});

describe('showLocation', () => {

  it('opens the index file that owns the node', async () => {
    const h = setup();
    await h.cmds.showLocation('foo');
    expect(h.status).toHaveBeenCalledWith('foo');
    expect(h.openByFilename).toHaveBeenCalledWith('i.root', { newTab: false });
  });

  it('EDGE: a node off the tree has no owning index: nothing opens', async () => {
    const h = setup();
    h.status.mockResolvedValue({ tree: { ancestors: [], children: [] } });
    await h.cmds.showLocation('stray');
    expect(h.openByFilename).not.toHaveBeenCalled();
  });

  it('FAILURE: a refused status tells the user, with the original error, and nothing opens', async () => {
    const h = setup();
    const error: Error = new Error('the index is refused');
    h.status.mockRejectedValue(error);
    await h.cmds.showLocation('foo');
    expect(h.fail).toHaveBeenCalledExactlyOnceWith('Could not show the location of "foo"', error);
    expect(h.openByFilename).not.toHaveBeenCalled();
  });

});

describe('commitCreate', () => {

  it('adds a leaf link under the resolved target', async () => {
    const h = setup();
    h.treeState.startCreate('leaf', 'foo');
    type(h, 'New Note');
    await h.cmds.commitCreate();
    expect(h.graft).toHaveBeenCalledWith('new-note', 'foo', { zombie: true });
  });

  it('prefixes branch nodes with i.', async () => {
    const h = setup();
    h.treeState.startCreate('branch', 'foo');
    type(h, 'Sub Area');
    await h.cmds.commitCreate();
    expect(h.graft).toHaveBeenCalledWith('i.sub-area', 'foo', { zombie: true });
  });

  it('with no target, adds under the root index', async () => {
    const h = setup();
    h.treeState.startCreate('leaf', null);
    type(h, 'loose');
    await h.cmds.commitCreate();
    expect(h.graft).toHaveBeenCalledWith('loose', 'i.root', { zombie: true });
  });

  it('ignores an empty input, and closes it', async () => {
    const h = setup();
    h.treeState.startCreate('leaf', 'foo');
    type(h, '   ');
    await h.cmds.commitCreate();
    expect(h.graft).not.toHaveBeenCalled();
    expect(get(h.treeState.createMode)).toBeNull();
  });

  it('closes the input before the write, so a blur mid-flight has nothing to cancel', async () => {
    const h = setup();
    let modeDuringWrite: string | null = 'unset';
    h.graft.mockImplementationOnce(async () => {
      modeDuringWrite = get(h.treeState.createMode);
    });
    h.treeState.startCreate('leaf', 'foo');
    type(h, 'note');
    await h.cmds.commitCreate();
    expect(modeDuringWrite).toBeNull();
  });

  it('on a missing index + confirm, creates the index file then retries the add', async () => {
    const h = setup('create');
    h.graft.mockRejectedValueOnce(MISSING());
    h.treeState.startCreate('leaf', 'i.sub');
    type(h, 'child');
    await h.cmds.commitCreate();
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ type: 'index-create' }));
    expect(h.createDoc).toHaveBeenCalledWith('i.sub');
    expect(h.graft).toHaveBeenCalledTimes(2);
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('on a missing index + cancel, creates nothing', async () => {
    const h = setup('cancel');
    h.graft.mockRejectedValueOnce(MISSING());
    h.treeState.startCreate('leaf', 'i.sub');
    type(h, 'child');
    await h.cmds.commitCreate();
    expect(h.createDoc).not.toHaveBeenCalled();
    expect(h.graft).toHaveBeenCalledTimes(1);
  });

  it('FAILURE: a failed index-file create tells the user, with the original error, and the add is not retried', async () => {
    const h = setup('create');
    const error: Error = new Error('EACCES');
    h.graft.mockRejectedValueOnce(MISSING());
    h.createDoc.mockRejectedValueOnce(error);
    h.treeState.startCreate('leaf', 'i.sub');
    type(h, 'child');
    await h.cmds.commitCreate();
    expect(h.fail).toHaveBeenCalledWith('Could not create the index file "i.sub"', error);
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[knowtree]' }));
    expect(h.graft).toHaveBeenCalledTimes(1);
  });

});

// the only file a knowtree create writes is a missing index file (the add itself is a
// link). when THAT name already exists elsewhere on disk, the shared conflict dialog settles it.
describe('commitCreate: the index file\'s name is taken', () => {

  function armConflict(h: Harness): void {
    h.graft.mockRejectedValueOnce(MISSING());
    h.createDoc.mockRejectedValueOnce(DUP());
    h.treeState.startCreate('leaf', 'i.sub');
    type(h, 'child');
  }

  it('asks with the shared four-option dialog', async () => {
    const h = setup('create');
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('abort');
    await h.cmds.commitCreate();
    expect(h.confirmAsk).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'name-conflict' }));
  });

  it('open: opens the occupant by path, adds nothing', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('open');
    await h.cmds.commitCreate();
    expect(h.openFilePath).toHaveBeenCalledWith('/elsewhere/i.sub.md', 'i.sub.md', { focusEditor: true });
    expect(h.graft).toHaveBeenCalledTimes(1);
  });

  it('overwrite: trashes the occupant, creates the index file, and attaches the node where asked', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('overwrite');
    await h.cmds.commitCreate();
    expect(h.overwriteOccupant).toHaveBeenCalledWith(expect.objectContaining({ filename: 'i.sub', existingUri: '/elsewhere/i.sub.md' }));
    expect(h.overwriteOccupant.mock.invocationCallOrder[0]).toBeLessThan(h.createDoc.mock.invocationCallOrder[1]);
    expect(h.createDoc).toHaveBeenCalledTimes(2);
    expect(h.graft).toHaveBeenLastCalledWith('child', 'i.sub', { zombie: true });
  });

  it('overwrite: the occupant\'s clean tabs follow to the new index file before the node attaches', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('overwrite');
    await h.cmds.commitCreate();
    expect(h.replaced).toHaveBeenCalledWith('/elsewhere/i.sub.md', '/vault/i.sub.md');
    expect(h.replaced.mock.invocationCallOrder[0]).toBeLessThan(h.graft.mock.invocationCallOrder.at(-1) ?? 0);
  });

  it('alter from the dialog: reopens the create input with the typed name, same target, no pill', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('alter');
    await h.cmds.commitCreate();
    expect(get(h.treeState.createMode)).toBe('leaf');
    expect(get(h.treeState.createTarget)).toBe('i.sub');
    expect(get(h.treeState.createValue)).toBe('child');
    expect(get(h.treeState.nameHint)).toBeNull();
  });

  it('the "pick another name" setting reopens the input with the pill', async () => {
    const h = setup('create', 'alter');
    armConflict(h);
    await h.cmds.commitCreate();
    expect(get(h.treeState.createMode)).toBe('leaf');
    expect(get(h.treeState.nameHint)).toBe(NAME_TAKEN_HINT);
  });

  it('abort from the dialog: the input stays closed, no pill', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('abort');
    await h.cmds.commitCreate();
    expect(get(h.treeState.createMode)).toBeNull();
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

  it('the abort setting flashes "not created" where the input was', async () => {
    const h = setup('create', 'abort');
    armConflict(h);
    await h.cmds.commitCreate();
    expect(get(h.treeState.createMode)).toBeNull();
    expect(get(h.treeState.refusedHint)?.text).toBe(NOT_CREATED_HINT);
  });

  it('failure: an overwrite that failed (and told the user) never recreates the index, and reopens the input', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('overwrite');
    h.overwriteOccupant.mockResolvedValueOnce(false);
    await h.cmds.commitCreate();
    expect(h.createDoc).toHaveBeenCalledTimes(1);
    expect(get(h.treeState.createMode)).toBe('leaf');
    expect(get(h.treeState.createValue)).toBe('child');
  });

  it('failure: a rejecting overwrite rejects and never recreates the index', async () => {
    const h = setup();
    armConflict(h);
    h.confirmAsk.mockResolvedValueOnce('create').mockResolvedValueOnce('overwrite');
    h.overwriteOccupant.mockRejectedValueOnce(new Error('trash failed'));
    await expect(h.cmds.commitCreate()).rejects.toThrow('trash failed');
    expect(h.createDoc).toHaveBeenCalledTimes(1);
  });

  it('failure: any other create error passes through untouched', async () => {
    const h = setup('create');
    h.graft.mockRejectedValueOnce(new Error('disk full'));
    h.treeState.startCreate('leaf', 'foo');
    type(h, 'child');
    await expect(h.cmds.commitCreate()).rejects.toThrow('disk full');
    expect(h.confirmAsk).not.toHaveBeenCalled();
  });

});

describe('commitRename', () => {

  it('renames the file (rippling wikilinks) + carries the selection to the new name', async () => {
    const h = setup();
    h.treeState.startRename('foo');
    h.treeState.renameValue.set('bar');
    await h.cmds.commitRename();
    expect(h.rename).toHaveBeenCalledWith('foo', 'bar');
    expect(get(h.treeState.selected)).toEqual(new Set(['bar']));
  });

  it('is a no-op when the name is unchanged', async () => {
    const h = setup();
    h.treeState.startRename('foo');   // renameValue stays 'foo'
    await h.cmds.commitRename();
    expect(h.rename).not.toHaveBeenCalled();
  });

  it('closes the input before the write, so a blur mid-flight has nothing to cancel', async () => {
    const h = setup();
    let targetDuringWrite: string | null = 'unset';
    h.rename.mockImplementationOnce(async () => { targetDuringWrite = get(h.treeState.renameTarget); });
    h.treeState.startRename('foo');
    h.treeState.renameValue.set('bar');
    await h.cmds.commitRename();
    expect(targetDuringWrite).toBeNull();
  });

});

describe('commitRename: the new name is taken', () => {

  const RENAME_DUP = (): synthesis.DuplicateFilenameError =>
    new synthesis.DuplicateFilenameError('bar', '/vault/bar.md', '/vault/foo.md');

  function armConflict(h: Harness): void {
    h.rename.mockRejectedValueOnce(RENAME_DUP());
    h.treeState.startRename('foo');
    h.treeState.renameValue.set('bar');
  }

  it('asks with the shared four-option dialog', async () => {
    const h = setup('abort');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ type: 'name-conflict' }));
  });

  it('open: opens the occupant by path; the cell keeps its old name', async () => {
    const h = setup('open');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.openFilePath).toHaveBeenCalledWith('/vault/bar.md', 'bar.md', { focusEditor: true });
    expect(h.rename).toHaveBeenCalledTimes(1);
    expect(get(h.treeState.selected)).not.toContain('bar');
  });

  it('overwrite: trashes the occupant, renames again, carries the selection', async () => {
    const h = setup('overwrite');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.overwriteOccupant).toHaveBeenCalledWith(expect.objectContaining({ filename: 'bar' }));
    expect(h.rename).toHaveBeenCalledTimes(2);
    expect(get(h.treeState.selected)).toEqual(new Set(['bar']));
  });

  it('overwrite: the occupant\'s clean tabs follow to the renamed note, where the index says it landed', async () => {
    const h = setup('overwrite');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.read).toHaveBeenCalledWith('bar');
    expect(h.replaced).toHaveBeenCalledWith('/vault/bar.md', '/vault/renamed.md');
  });

  it('alter from the dialog: reopens the rename prefilled with the attempted name, no pill', async () => {
    const h = setup('alter');
    armConflict(h);
    await h.cmds.commitRename();
    expect(get(h.treeState.renameTarget)).toBe('foo');
    expect(get(h.treeState.renameValue)).toBe('bar');
    expect(get(h.treeState.nameHint)).toBeNull();
  });

  it('the "pick another name" setting reopens the rename with the pill', async () => {
    const h = setup('abort', 'alter');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.confirmAsk).not.toHaveBeenCalled();
    expect(get(h.treeState.renameTarget)).toBe('foo');
    expect(get(h.treeState.nameHint)).toBe(NAME_TAKEN_HINT);
  });

  it('abort from the dialog: nothing renamed, input stays closed, no pill', async () => {
    const h = setup('abort');
    armConflict(h);
    await h.cmds.commitRename();
    expect(h.rename).toHaveBeenCalledTimes(1);
    expect(get(h.treeState.renameTarget)).toBeNull();
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

  it('the abort setting flashes "not renamed" where the input was', async () => {
    const h = setup('abort', 'abort');
    armConflict(h);
    await h.cmds.commitRename();
    expect(get(h.treeState.refusedHint)?.text).toBe(NOT_RENAMED_HINT);
  });

  it('failure: an overwrite that failed (and told the user) never renames again, input stays closed', async () => {
    const h = setup('overwrite');
    armConflict(h);
    h.overwriteOccupant.mockResolvedValueOnce(false);
    await h.cmds.commitRename();
    expect(h.rename).toHaveBeenCalledTimes(1);
    expect(get(h.treeState.renameTarget)).toBeNull();
  });

  it('failure: a rejecting overwrite rejects and never renames again', async () => {
    const h = setup('overwrite');
    armConflict(h);
    h.overwriteOccupant.mockRejectedValueOnce(new Error('trash failed'));
    await expect(h.cmds.commitRename()).rejects.toThrow('trash failed');
    expect(h.rename).toHaveBeenCalledTimes(1);
  });

  it('failure: any other rename error passes through untouched', async () => {
    const h = setup('abort');
    h.rename.mockRejectedValueOnce(new Error('disk full'));
    h.treeState.startRename('foo');
    h.treeState.renameValue.set('bar');
    await expect(h.cmds.commitRename()).rejects.toThrow('disk full');
    expect(h.confirmAsk).not.toHaveBeenCalled();
  });

});
