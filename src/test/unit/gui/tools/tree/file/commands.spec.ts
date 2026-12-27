import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import { createFileCommands, type FileCommands, type FileCommandDeps } from '$lib/gui/tools/tree/file/commands';
import { createFileTreeState, type FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { RenameOutcome } from '$lib/gui/tools/tree/file/rename';
import type { FileSystemNode, FileTreeFocusNode } from '$lib/gui/tools/tree/file/types';

// Stub the fs-coordinator module so the real one (which imports the caml-mkdn parser
// stack) never loads under vitest — the lifecycle only needs the error CLASS for its
// `instanceof` conflict branch, not the whole FileOps machinery. Keeps this unit test
// hermetic and independent of the linked base libs being built.
// spread the real module (so the funnelled namespaces — twine, etc. — are present), then
// override only DuplicateFilenameError with a lightweight stand-in the specs construct.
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

/**
 * characterization tests for the FileTree mutation lifecycle behind
 * FileTree.svelte. They lock create / rename (the row keeps its disk name until the
 * rename lands) / move / delete (single, multi, folder) / open, and the mid-flow confirm
 * dialogs. The component keeps only
 * wiring + markup; this is where the vault-mutating logic is tested
 */

function mockFs() {
  return {
    createDir: vi.fn().mockResolvedValue(undefined),
    writeTextFile: vi.fn().mockResolvedValue(undefined),
    renameFile: vi.fn().mockResolvedValue(undefined),
    removeFile: vi.fn().mockResolvedValue(undefined),
    removeDir: vi.fn().mockResolvedValue(undefined),
  };
}

function mockPath() {
  return {
    join: vi.fn(async (...parts: string[]) => parts.join('/')),
    dirname: vi.fn(async (p: string) => p.split('/').slice(0, -1).join('/')),
  };
}

function makeTree(): FileSystemNode {
  return {
    path: '/vault',
    name: 'vault',
    type: 'folder',
    expanded: true,
    children: [
      { path: '/vault/docs', name: 'docs', type: 'folder', expanded: true, children: [
        { path: '/vault/docs/readme.md', name: 'readme.md', type: 'file' },
      ]},
      { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
    ],
  };
}

interface Harness {
  overwriteOccupant: ReturnType<typeof vi.fn>;
  replaced: ReturnType<typeof vi.fn>;
  fail: ReturnType<typeof vi.fn>;
  cmds: FileCommands;
  treeState: FileTreeState;
  tree: FileSystemNode;
  fs: ReturnType<typeof mockFs>;
  path: ReturnType<typeof mockPath>;
  confirmAsk: ReturnType<typeof vi.fn>;
  read: ReturnType<typeof vi.fn>;
  createDoc: ReturnType<typeof vi.fn>;
  reveal: ReturnType<typeof vi.fn>;
  invalidate: ReturnType<typeof vi.fn>;
  /** the raw binary write a drop lands bytes through */
  writeBinaryFile: ReturnType<typeof vi.fn>;
  /** a listing replaced the live tree: `getTree` answers with `next` from now on */
  setTree: (next: FileSystemNode) => void;
  cb: {
    onopen: ReturnType<typeof vi.fn>;
    oncreate: ReturnType<typeof vi.fn>;
    onrename: ReturnType<typeof vi.fn>;
    ondelete: ReturnType<typeof vi.fn>;
    onreveal: ReturnType<typeof vi.fn>;
  };
}

function setup(overrides: { confirmChoice?: string; conflictDefault?: string; createDoc?: ReturnType<typeof vi.fn>; delDest?: synthesis.DelDest; unsaved?: Record<string, string[]> } = {}): Harness {
  const fs = mockFs();
  const path = mockPath();
  const treeState = createFileTreeState();
  const tree = makeTree();
  let liveTree: FileSystemNode = tree;
  const writeBinaryFile = vi.fn().mockResolvedValue(undefined);
  const confirmAsk = vi.fn().mockResolvedValue(overrides.confirmChoice ?? 'cancel');
  const read = vi.fn().mockResolvedValue({ name: 'notes', uri: '/vault/notes.md', content: 'file body' });
  const createDoc = overrides.createDoc ?? vi.fn().mockResolvedValue(null);
  const reveal = vi.fn().mockResolvedValue(undefined);
  const invalidate = vi.fn();
  const overwriteOccupant = vi.fn().mockResolvedValue(true);
  const replaced = vi.fn().mockResolvedValue(undefined);
  const fail = vi.fn();
  const cb = {
    onopen: vi.fn(),
    oncreate: vi.fn(),
    onrename: vi.fn().mockResolvedValue(true),
    ondelete: vi.fn(),
    onreveal: vi.fn(),
  };
  const deps: FileCommandDeps = {
    coordFs: fs,
    rawFs: {
      writeBinaryFile,
      renameFile: async (): Promise<void> => {},
      removeFile: async (): Promise<void> => {},
      exists: async (): Promise<boolean> => false,
    },
    takenName: async (): Promise<null> => null,
    syncExternal: async (): Promise<number> => 0,
    path,
    overwriteOccupant,
    replaced,
    fail,
    createDoc: createDoc as unknown as FileCommandDeps['createDoc'],
    read,
    reveal,
    confirm: { ask: confirmAsk, askName: async (): Promise<string | null> => null, nameConflictDefault: (): string => overrides.conflictDefault ?? 'ask' },
    delDest: (): synthesis.DelDest => overrides.delDest ?? 'trash',
    unsavedAt: (p: string): string[] => overrides.unsaved?.[p] ?? [],
    treeState,
    getTree: () => liveTree,
    invalidate,
    genId: () => 'fe-test',
    callbacks: cb,
  };
  return {
    overwriteOccupant, replaced, fail, cmds: createFileCommands(deps), treeState, tree, fs, path, confirmAsk, read, createDoc, reveal, invalidate, cb,
    writeBinaryFile,
    setTree: (next: FileSystemNode): void => { liveTree = next; },
  };
}

// openFile

describe('openFile', () => {

  it('reads text content then emits onopen', async () => {
    const h = setup();
    await h.cmds.openFile({ path: '/vault/notes.md', name: 'notes.md' });
    expect(h.read).toHaveBeenCalledWith('/vault/notes.md');
    expect(h.cb.onopen).toHaveBeenCalledWith({ path: '/vault/notes.md', name: 'notes.md', content: 'file body', newTab: undefined });
  });

  it('skips the text read for media files (empty content)', async () => {
    const h = setup();
    await h.cmds.openFile({ path: '/vault/pic.png', name: 'pic.png' });
    expect(h.read).not.toHaveBeenCalled();
    expect(h.cb.onopen).toHaveBeenCalledWith({ path: '/vault/pic.png', name: 'pic.png', content: '', newTab: undefined });
  });

  it('clears the selection (modeless: opening drops any handle selection)', async () => {
    const h = setup();
    h.treeState.selected.set(new Set(['/vault/notes.md']));
    await h.cmds.openFile({ path: '/vault/notes.md', name: 'notes.md' });
    expect(get(h.treeState.selected).size).toBe(0);
  });

  it('success: a clean open tells the user nothing', async () => {
    const h = setup();
    await h.cmds.openFile({ path: '/vault/notes.md', name: 'notes.md' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('failure: a failed read toasts with the original error and opens nothing', async () => {
    const h = setup();
    h.read.mockRejectedValueOnce(new Error('EACCES: permission denied'));
    await expect(h.cmds.openFile({ path: '/vault/notes.md', name: 'notes.md' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not open "notes.md"', expect.objectContaining({ message: 'EACCES: permission denied' }));
    expect(h.cb.onopen).not.toHaveBeenCalled();
  });

});

// create

describe('startCreateNode', () => {

  it('inserts a placeholder under the focused folder + enters create mode', async () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    await h.cmds.startCreateNode('file');
    const docs = h.tree.children![0];
    expect(docs.children!.some(c => c.name === 'untitled.md')).toBe(true);
    expect(get(h.treeState.focusNode).isCreatingNewNode).toBe(true);
    expect(h.invalidate).toHaveBeenCalled();
  });

  it('creates at root when nothing is focused', async () => {
    const h = setup();
    await h.cmds.startCreateNode('folder');
    expect(h.tree.children!.some(c => c.name === 'New Folder' && c.type === 'folder')).toBe(true);
  });

});

describe('confirmCreateNode', () => {

  it('calls oncreate on a successful disk create', async () => {
    const createDoc = vi.fn().mockResolvedValue({ path: '/vault/docs/new.md', filename: 'new' });
    const h = setup({ createDoc });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'new.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'new.md' });
    expect(h.cb.oncreate).toHaveBeenCalledWith({ path: '/vault/docs/new.md', name: 'new.md', type: 'file' });
  });

  it('on a name conflict + "open", emits onopen for the existing file', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'open' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(h.confirmAsk).toHaveBeenCalled();
    expect(h.cb.onopen).toHaveBeenCalledWith({ path: '/vault/other/dup.md', name: 'dup.md', content: '' });
  });

  it('on a name conflict + "open" with media holding the name, onopen carries the media file\'s own name', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('pic', '/vault/pic.png', '/vault/docs/pic.md'));
    const h = setup({ createDoc, confirmChoice: 'open' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'pic', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'pic' });
    expect(h.cb.onopen).toHaveBeenCalledWith({ path: '/vault/pic.png', name: 'pic.png', content: '' });
  });

  it('on a name conflict + "overwrite", removes the occupant, then creates', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const conflict = new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md');
    const createDoc = vi.fn().mockRejectedValueOnce(conflict).mockResolvedValue({ path: '/vault/docs/dup.md', filename: 'dup' });
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(h.overwriteOccupant).toHaveBeenCalledWith(conflict);
    expect(createDoc).toHaveBeenCalledTimes(2);
    expect(h.cb.oncreate).toHaveBeenCalled();
  });

  it('on a name conflict + "overwrite", the occupant\'s clean tabs follow to the new file before it opens', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const conflict = new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md');
    const createDoc = vi.fn().mockRejectedValueOnce(conflict).mockResolvedValue({ path: '/vault/docs/dup.md', filename: 'dup' });
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(h.replaced).toHaveBeenCalledWith('/vault/other/dup.md', '/vault/docs/dup.md');
    expect(h.replaced.mock.invocationCallOrder[0]).toBeLessThan(h.cb.oncreate.mock.invocationCallOrder[0]);
  });

  it('failure: an overwrite that failed follows no tab', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.overwriteOccupant.mockResolvedValueOnce(false);
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(h.replaced).not.toHaveBeenCalled();
  });

  it('failure: an overwrite that failed (and told the user) creates nothing', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.overwriteOccupant.mockResolvedValueOnce(false);
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(createDoc).toHaveBeenCalledTimes(1);
    expect(h.cb.oncreate).not.toHaveBeenCalled();
  });

  it('failure: a rejecting overwrite rejects and creates nothing', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.overwriteOccupant.mockRejectedValueOnce(new Error('no trash'));
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await expect(h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' })).rejects.toThrow(/no trash/);
    expect(createDoc).toHaveBeenCalledTimes(1);
  });

  it('the "pick another name" setting flashes a hint beside the reopened input', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'alter', conflictDefault: 'alter' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.nameHint)).toBe('name exists, try another');
  });

  it('the abort setting flashes where the input was', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'abort', conflictDefault: 'abort' });
    h.treeState.noteInputRect({ left: 1, top: 2, bottom: 3 } as DOMRect);
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.refusedHint)?.text).toBe('name exists, not created');
    expect(get(h.treeState.refusedHint)?.rect?.left).toBe(1);
  });

  it('choosing "abort" in the dialog flashes nothing', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'abort' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

  it('choosing "pick another name" in the dialog shows no hint: the dialog already said why', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'alter' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.nameHint)).toBeNull();
  });

  it('on a name conflict + "alter", re-opens the inline create input', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'alter' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.focusNode).isCreatingNewNode).toBe(true);
    const docs = h.tree.children![0];
    expect(docs.children!.some(c => c.name === 'dup.md')).toBe(true);
  });

});

describe('confirmCreateNode: a failed create tells the user', () => {

  it('success: a clean create tells the user nothing', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/docs', name: 'new.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'new.md' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('failure: a failed file write toasts with the original error and creates nothing', async () => {
    const h = setup();
    h.fs.writeTextFile.mockRejectedValueOnce(new Error('EACCES: permission denied'));
    h.treeState.resetFocus({ path: '/vault/docs', name: 'new.md', type: 'file', isCreatingNewNode: true });
    await expect(h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'new.md' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not create "new.md"', expect.objectContaining({ message: 'EACCES: permission denied' }));
    expect(h.cb.oncreate).not.toHaveBeenCalled();
    // the placeholder cell is gone, so the tree redraws without it
    expect(h.invalidate).toHaveBeenCalled();
  });

  it('failure: a failed folder create toasts', async () => {
    const h = setup();
    h.fs.createDir.mockRejectedValueOnce(new Error('EROFS: read-only file system'));
    h.treeState.resetFocus({ path: '/vault', name: 'src', type: 'folder', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault', name: 'src' });
    expect(h.fail).toHaveBeenCalledWith('Could not create "src"', expect.objectContaining({ message: 'EROFS: read-only file system' }));
  });

  it('failure: a disk failure on the create after an overwrite toasts too', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn()
                        .mockRejectedValueOnce(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'))
                        .mockRejectedValueOnce(new Error('EACCES: permission denied'));
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await expect(h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not create "dup.md"', expect.objectContaining({ message: 'EACCES: permission denied' }));
    expect(h.cb.oncreate).not.toHaveBeenCalled();
  });

  it('edge: a name conflict is not a failure toast (the conflict dialog handles it)', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'abort' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(h.confirmAsk).toHaveBeenCalled();
    expect(h.fail).not.toHaveBeenCalled();
  });

});

describe('confirmCreateNode: a bare file name is a Markdown note', () => {

  it('a bare file name is written with .md', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/docs', name: 'tt-new', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'tt-new' });
    expect(h.fs.writeTextFile).toHaveBeenCalledWith('/vault/docs/tt-new.md', '');
    expect(h.cb.oncreate).toHaveBeenCalledWith({ path: '/vault/docs/tt-new.md', name: 'tt-new.md', type: 'file' });
  });

  it('a bare file name takes the doctype-aware create', async () => {
    const createDoc = vi.fn().mockResolvedValue({ path: '/vault/docs/i.tt-new.md', filename: 'i.tt-new' });
    const h = setup({ createDoc });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'tt-new', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'tt-new' });
    expect(createDoc).toHaveBeenCalledWith('tt-new', { parentDir: '/vault/docs' });
  });

  it('a file name with another extension keeps it', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/docs', name: 'notes.toml', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'notes.toml' });
    expect(h.fs.writeTextFile).toHaveBeenCalledWith('/vault/docs/notes.toml', '');
    expect(h.cb.oncreate).toHaveBeenCalledWith({ path: '/vault/docs/notes.toml', name: 'notes.toml', type: 'file' });
  });

  it('a dotfile name keeps it', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/docs', name: '.gitignore', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: '.gitignore' });
    expect(h.fs.writeTextFile).toHaveBeenCalledWith('/vault/docs/.gitignore', '');
  });

  it('a bare folder name stays bare', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault', name: 'src', type: 'folder', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault', name: 'src' });
    expect(h.fs.createDir).toHaveBeenCalledWith('/vault/src', { recursive: true });
    expect(h.cb.oncreate).toHaveBeenCalledWith({ path: '/vault/src', name: 'src', type: 'folder' });
  });

  it('a taken bare name reopens the input with the .md name', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'alter' });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup' });
    expect(get(h.treeState.focusNode).name).toBe('dup.md');
  });

});

describe('cancelCreateNode', () => {

  it('removes the placeholder + resets focus', async () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    await h.cmds.startCreateNode('file');
    h.cmds.cancelCreateNode();
    const docs = h.tree.children![0];
    expect(docs.children!.some(c => c.name === 'untitled.md')).toBe(false);
    expect(get(h.treeState.focusNode).isCreatingNewNode).toBe(false);
  });

  it('edge: a placeholder renamed by typing is removed', async () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    await h.cmds.startCreateNode('file');
    const docs = h.tree.children![0];
    // the row's input is bound to its name
    docs.children!.find(c => c.name === 'untitled.md')!.name = 'typed.md';
    h.cmds.cancelCreateNode();
    expect(docs.children!.map(c => c.name)).toEqual(['readme.md']);
  });

  it('edge: a placeholder reopened over a name taken in its folder leaves that file\'s row', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('readme', '/vault/docs/readme.md', '/vault/docs/readme.md'));
    const h = setup({ createDoc, confirmChoice: 'alter', conflictDefault: 'alter' });
    h.treeState.cursorTo({ path: '/vault/docs', name: 'docs', type: 'folder' });
    await h.cmds.startCreateNode('file');
    const docs = h.tree.children![0];
    docs.children!.find(c => c.name === 'untitled.md')!.name = 'readme.md';
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'readme.md' });
    expect(docs.children!.map(c => c.name)).toEqual(['readme.md', 'readme.md']);
    h.cmds.cancelCreateNode();
    expect(docs.children!.map(c => c.name)).toEqual(['readme.md']);
    expect(docs.children![0].id).toBeUndefined();
  });

});

// rename

/** the vault's top rows as the tree holds them, each as name@path */
function rows(tree: FileSystemNode): string[] {
  return tree.children!.map((n: FileSystemNode): string => `${n.name}@${n.path}`);
}

/** what the tree showed while onrename asked the user */
interface Asked {
  rows: string[];
  focus: FileTreeFocusNode;
}

/** onrename asks the user, then answers: each ask notes the rows and the cursor */
function askThen(h: Harness, answer: () => RenameOutcome): Asked[] {
  const asked: Asked[] = [];
  h.cb.onrename.mockImplementation(async (): Promise<RenameOutcome> => {
    asked.push({ rows: rows(h.tree), focus: get(h.treeState.focusNode) });
    return answer();
  });
  return asked;
}

describe('startRenameNode', () => {

  it('opens the input on the cursor row, holding the row\'s name', () => {
    const h = setup();
    h.treeState.cursorTo({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    h.treeState.renameValue.set('stale.md');
    h.cmds.startRenameNode();
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', isRenamingNode: true }));
    expect(get(h.treeState.renameValue)).toBe('notes.md');
  });

});

describe('renameNode', () => {

  it('cancels (no-op) when the name is unchanged', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'notes.md' });
    expect(h.cb.onrename).not.toHaveBeenCalled();
  });

  it('renames the row when onrename applies (true)', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue(true);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(h.cb.onrename).toHaveBeenCalled();
    expect(h.tree.children!.some(c => c.name === 'renamed.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(false);
  });

  it('keeps the row as disk has it when onrename declines (false)', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue(false);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    // disk was never touched
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'renamed.md')).toBe(false);
  });

  it('on "retry" with the "pick another name" setting, flashes the hint', async () => {
    const h = setup({ conflictDefault: 'alter' });
    h.cb.onrename.mockResolvedValue('retry');
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(get(h.treeState.nameHint)).toBe('name exists, try another');
  });

  it('on "refused", flashes why', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue('refused');
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(get(h.treeState.refusedHint)?.text).toBe('name exists, not renamed');
    expect(get(h.treeState.focusNode).isRenamingNode).toBeFalsy();
  });

  it('on a plain decline, flashes nothing', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue(false);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

  it('a working rename tells the user nothing', async () => {
    const h = setup();
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed path step tells the user and keeps the old name, with the editor closed', async () => {
    const h = setup();
    const error: Error = new Error('ipc down');
    h.path.dirname.mockRejectedValueOnce(error);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    await expect(h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not rename "notes.md"', error);
    expect(h.cb.onrename).not.toHaveBeenCalled();
    expect(h.tree.children!.some(c => c.name === 'notes.md' && c.path === '/vault/notes.md')).toBe(true);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md' }));
    expect(get(h.treeState.focusNode).isRenamingNode).toBeFalsy();
    expect(h.invalidate).toHaveBeenCalled();
  });

  it('EDGE: a declined rename keeps the cell, with one path step', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue(false);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(h.path.dirname).toHaveBeenCalledTimes(1);
    expect(h.tree.children!.some(c => c.name === 'notes.md' && c.path === '/vault/notes.md')).toBe(true);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md' }));
  });

  it('on "retry", re-enters rename mode', async () => {
    const h = setup();
    h.cb.onrename.mockResolvedValue('retry');
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(get(h.treeState.focusNode).isRenamingNode).toBe(true);
  });

  it('while onrename asks the user, the row shows the name disk has', async () => {
    const h = setup();
    let answer: (applied: boolean) => void = (): void => {};
    h.cb.onrename.mockImplementation((): Promise<boolean> => new Promise<boolean>((resolve: (applied: boolean) => void): void => { answer = resolve; }));
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    const settled: Promise<void> = h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    await vi.waitFor(() => expect(h.cb.onrename).toHaveBeenCalled());
    expect(h.tree.children!.some(c => c.name === 'notes.md' && c.path === '/vault/notes.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'renamed.md')).toBe(false);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: false }));
    answer(true);
    await settled;
    expect(h.tree.children!.some(c => c.name === 'renamed.md' && c.path === '/vault/renamed.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(false);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/renamed.md', name: 'renamed.md' }));
  });

  it('a rename declined after the user was asked keeps the row as disk has it', async () => {
    const h = setup();
    const asked: Asked[] = askThen(h, (): RenameOutcome => false);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(asked.map((a: Asked): string[] => a.rows)).toEqual([['docs@/vault/docs', 'notes.md@/vault/notes.md']]);
    expect(rows(h.tree)).toEqual(['docs@/vault/docs', 'notes.md@/vault/notes.md']);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: false }));
  });

  it('error: a rename the vault refuses tells the user why and keeps the cell, with the editor closed', async () => {
    const h = setup();
    const error: Error = new Error('the index is refused');
    h.cb.onrename.mockRejectedValue(error);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    await expect(h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not rename "notes.md"', error);
    expect(h.tree.children!.some(c => c.name === 'notes.md' && c.path === '/vault/notes.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'renamed.md')).toBe(false);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md' }));
    expect(get(h.treeState.focusNode).isRenamingNode).toBeFalsy();
    expect(get(h.treeState.refusedHint)).toBeNull();
  });

});

describe('renameNode: the row while the user is asked, and after the answer', () => {

  it('happy path: a rename that lands shows the disk name under the dialog, then the new name', async () => {
    const h = setup();
    const asked: Asked[] = askThen(h, (): RenameOutcome => true);
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    h.treeState.renameValue.set('renamed.md');
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(asked).toEqual([{
      rows: ['docs@/vault/docs', 'notes.md@/vault/notes.md'],
      focus: expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: false }),
    }]);
    expect(rows(h.tree)).toEqual(['docs@/vault/docs', 'renamed.md@/vault/renamed.md']);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/renamed.md', name: 'renamed.md', isRenamingNode: false }));
  });

  it('happy path: Pick another name reopens the input on the row, holding its old name', async () => {
    const h = setup();
    const asked: Asked[] = askThen(h, (): RenameOutcome => 'retry');
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    h.treeState.renameValue.set('renamed.md');
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(asked.map((a: Asked): string[] => a.rows)).toEqual([['docs@/vault/docs', 'notes.md@/vault/notes.md']]);
    expect(rows(h.tree)).toEqual(['docs@/vault/docs', 'notes.md@/vault/notes.md']);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: true }));
    expect(get(h.treeState.renameValue)).toBe('notes.md');
  });

  it('warning: a refused rename keeps the disk name under the dialog and after it', async () => {
    const h = setup();
    const asked: Asked[] = askThen(h, (): RenameOutcome => 'refused');
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    h.treeState.renameValue.set('renamed.md');
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(asked.map((a: Asked): string[] => a.rows)).toEqual([['docs@/vault/docs', 'notes.md@/vault/notes.md']]);
    expect(rows(h.tree)).toEqual(['docs@/vault/docs', 'notes.md@/vault/notes.md']);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: false }));
  });

  it('error: a rename that fails after the user was asked keeps the disk name under the dialog and after it', async () => {
    const h = setup();
    const error: Error = new Error('disk full');
    const asked: Asked[] = askThen(h, (): RenameOutcome => { throw error; });
    h.treeState.resetFocus({ path: '/vault/notes.md', name: 'notes.md', type: 'file', isRenamingNode: true });
    h.treeState.renameValue.set('renamed.md');
    await h.cmds.renameNode({ path: '/vault/notes.md', newName: 'renamed.md' });
    expect(h.fail).toHaveBeenCalledWith('Could not rename "notes.md"', error);
    expect(asked.map((a: Asked): string[] => a.rows)).toEqual([['docs@/vault/docs', 'notes.md@/vault/notes.md']]);
    expect(rows(h.tree)).toEqual(['docs@/vault/docs', 'notes.md@/vault/notes.md']);
    expect(get(h.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/notes.md', name: 'notes.md', isRenamingNode: false }));
  });

});

// move

describe('performMove', () => {

  it('moves the file + clears selection', async () => {
    const h = setup();
    h.treeState.selected.set(new Set(['/vault/notes.md']));
    await h.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' });
    expect(get(h.treeState.selected).size).toBe(0);
    const docs = h.tree.children![0];
    expect(docs.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('success: a clean move tells the user nothing', async () => {
    const h = setup();
    await h.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('failure: a failed disk move toasts with the original error and leaves the node in place', async () => {
    const h = setup();
    h.fs.renameFile.mockRejectedValueOnce(new Error('EXDEV: cross-device move'));
    await expect(h.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not move "notes.md"', expect.objectContaining({ message: 'EXDEV: cross-device move' }));
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('edge: a move that changes nothing (same folder) is not a failure', async () => {
    const h = setup();
    await h.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault' });
    expect(h.fail).not.toHaveBeenCalled();
  });

});

// a listing that lands during a disk write replaces the live tree (FileTree.svelte assigns a
// new root): the row the write made joins THAT tree, not the one the command started with

describe('a listing that replaces the tree during the disk write', () => {

  it('a created row joins the tree the listing put in place', async () => {
    const h = setup();
    const live = makeTree();
    h.fs.writeTextFile.mockImplementationOnce(async () => { h.setTree(live); });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'new.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'new.md' });
    expect(live.children![0].children!.some(c => c.path === '/vault/docs/new.md')).toBe(true);
  });

  it('a moved row lands in the tree the listing put in place', async () => {
    const h = setup();
    const live = makeTree();
    h.fs.renameFile.mockImplementationOnce(async () => { h.setTree(live); });
    await h.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' });
    expect(live.children!.some(c => c.name === 'notes.md')).toBe(false);
    expect(live.children![0].children!.some(c => c.path === '/vault/docs/notes.md')).toBe(true);
  });

  it('a copied row joins the tree the listing put in place', async () => {
    const h = setup();
    const live = makeTree();
    h.writeBinaryFile.mockImplementationOnce(async () => { h.setTree(live); });
    await h.cmds.dropFiles({ files: [{ name: 'photo.png', arrayBuffer: async () => new ArrayBuffer(1) }], targetPath: '/vault/docs' });
    expect(live.children![0].children!.some(c => c.path === '/vault/docs/photo.png')).toBe(true);
  });

  it('a deleted row leaves the tree the listing put in place', async () => {
    const h = setup({ confirmChoice: 'delete' });
    const live = makeTree();
    h.fs.removeFile.mockImplementationOnce(async () => { h.setTree(live); });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(live.children!.some(c => c.name === 'notes.md')).toBe(false);
  });

});

// a listing that lands while the taken name dialog waits replaces the live tree the same way:
// the reopened name input sits in THAT tree, not the one the command started with

describe('a listing that replaces the tree while the taken name dialog waits', () => {

  it('Pick another name reopens the input in the tree the listing put in place', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc });
    const live = makeTree();
    h.confirmAsk.mockImplementationOnce(async () => { h.setTree(live); return 'alter'; });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.focusNode).isCreatingNewNode).toBe(true);
    expect(live.children![0].children!.some(c => c.name === 'dup.md')).toBe(true);
    expect(h.tree.children![0].children!.some(c => c.name === 'dup.md')).toBe(false);
  });

  it('a failed overwrite reopens the input in the tree the listing put in place', async () => {
    const { DuplicateFilenameError } = await import('@wikibonsai/synth-core');
    const createDoc = vi.fn().mockRejectedValue(new DuplicateFilenameError('dup', '/vault/other/dup.md', '/vault/docs/dup.md'));
    const h = setup({ createDoc, confirmChoice: 'overwrite' });
    const live = makeTree();
    h.overwriteOccupant.mockImplementationOnce(async () => { h.setTree(live); return false; });
    h.treeState.resetFocus({ path: '/vault/docs', name: 'dup.md', type: 'file', isCreatingNewNode: true });
    await h.cmds.confirmCreateNode({ path: '/vault/docs', name: 'dup.md' });
    expect(get(h.treeState.focusNode).isCreatingNewNode).toBe(true);
    expect(live.children![0].children!.some(c => c.name === 'dup.md')).toBe(true);
  });

});

// delete

describe('startDeleteNode', () => {

  it('single-file delete asks with the file-delete prompt then deletes on confirm', async () => {
    const h = setup({ confirmChoice: 'delete' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ type: 'file-delete' }));
    expect(h.cb.ondelete).toHaveBeenCalledWith({ path: '/vault/notes.md', name: 'notes.md', type: 'file' });
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(false);
  });

  it('does nothing when the delete confirm is cancelled', async () => {
    const h = setup({ confirmChoice: 'cancel' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.cb.ondelete).not.toHaveBeenCalled();
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('folder delete uses the stronger folder-delete prompt', async () => {
    const h = setup({ confirmChoice: 'cancel' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ type: 'folder-delete' }));
  });

  it('the note confirm says the note moves to the trash when the delete setting is the trash', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'trash' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move "notes.md" to the trash?' }));
  });

  it('the note confirm says the delete is permanent when the delete setting is permanent', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'rm' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Delete "notes.md" permanently? This cannot be undone.' }));
  });

  it('the folder confirm says the folder and its contents move to the trash when the delete setting is the trash', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'trash' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move the folder "docs" and all its contents to the trash?' }));
  });

  it('the folder confirm says the delete is permanent when the delete setting is permanent', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'rm' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Delete the folder "docs" and all its contents permanently? This cannot be undone.' }));
  });

  it('the multi-select confirm says the items move to the trash when the delete setting is the trash', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'trash' });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move 2 items to the trash?' }));
  });

  it('the multi-select confirm says the delete is permanent when the delete setting is permanent', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'rm' });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Delete 2 items permanently? This cannot be undone.' }));
  });

  it('the note confirm button reads Move to trash when the delete setting is the trash', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'trash' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ actions: [{ label: 'Move to trash', value: 'delete', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }] }));
  });

  it('the note confirm button reads Delete when the delete setting is permanent', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'rm' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ actions: [{ label: 'Delete', value: 'delete', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }] }));
  });

  it('the multi-select confirm button reads Move to trash when the delete setting is the trash', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'trash' });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ actions: [{ label: 'Move to trash', value: 'delete', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }] }));
  });

  it('the note confirm names the note when it has unsaved edits', async () => {
    const h = setup({ confirmChoice: 'cancel', unsaved: { '/vault/notes.md': ['/vault/notes.md'] } });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move "notes.md" to the trash? "notes.md" has unsaved edits, which stay in its tab.' }));
  });

  it('the permanent note confirm names the note when it has unsaved edits', async () => {
    const h = setup({ confirmChoice: 'cancel', delDest: 'rm', unsaved: { '/vault/notes.md': ['/vault/notes.md'] } });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Delete "notes.md" permanently? This cannot be undone. "notes.md" has unsaved edits, which stay in its tab.' }));
  });

  it('the folder confirm names the notes under it with unsaved edits', async () => {
    const h = setup({ confirmChoice: 'cancel', unsaved: { '/vault/docs': ['/vault/docs/readme.md', '/vault/docs/deep/b.md'] } });
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move the folder "docs" and all its contents to the trash? "readme.md" and "b.md" have unsaved edits, which stay in their tabs.' }));
  });

  it('the multi-select confirm names the notes with unsaved edits across the selection', async () => {
    const h = setup({ confirmChoice: 'cancel', unsaved: { '/vault/notes.md': ['/vault/notes.md'], '/vault/docs': ['/vault/docs/readme.md'] } });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move 2 items to the trash? "notes.md" and "readme.md" have unsaved edits, which stay in their tabs.' }));
  });

  it('edge: a note selected along with its folder is named once', async () => {
    const h = setup({ confirmChoice: 'cancel', unsaved: { '/vault/docs': ['/vault/docs/readme.md'], '/vault/docs/readme.md': ['/vault/docs/readme.md'] } });
    h.treeState.selected.set(new Set(['/vault/docs', '/vault/docs/readme.md']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: 'Move 2 items to the trash? "readme.md" has unsaved edits, which stay in its tab.' }));
  });

  it('multi-select delete removes every selected node on confirm', async () => {
    const h = setup({ confirmChoice: 'delete' });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('2 items') }));
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(false);
    expect(h.tree.children!.some(c => c.name === 'docs')).toBe(false);
  });

  it('a delete that works tells the user nothing', async () => {
    const h = setup({ confirmChoice: 'delete' });
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('failure: a failed file delete tells the user why, and nothing acts as if it worked', async () => {
    const h = setup({ confirmChoice: 'delete' });
    h.fs.removeFile.mockRejectedValueOnce(new Error('EBUSY: resource busy'));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.fail).toHaveBeenCalledWith('Could not delete "notes.md"', expect.objectContaining({ message: 'EBUSY: resource busy' }));
    expect(h.cb.ondelete).not.toHaveBeenCalled();
    expect(h.invalidate).not.toHaveBeenCalled();
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('failure: a failed folder delete tells the user why', async () => {
    const h = setup({ confirmChoice: 'delete' });
    h.fs.removeDir.mockRejectedValueOnce(new Error('delete setting: unknown destination "shred"'));
    await h.cmds.startDeleteNode({ nodePath: '/vault/docs', nodeName: 'docs', nodeType: 'folder' });
    expect(h.fail).toHaveBeenCalledWith('Could not delete "docs"', expect.objectContaining({ message: expect.stringMatching(/shred/) }));
    expect(h.cb.ondelete).not.toHaveBeenCalled();
    expect(h.tree.children!.some(c => c.name === 'docs')).toBe(true);
  });

  it('failure: in a multi-select delete, one failure is told and the rest still go', async () => {
    const h = setup({ confirmChoice: 'delete' });
    h.treeState.selected.set(new Set(['/vault/notes.md', '/vault/docs']));
    h.fs.removeFile.mockRejectedValueOnce(new Error('EBUSY: resource busy'));
    await h.cmds.startDeleteNode({ nodePath: '/vault/notes.md', nodeName: 'notes.md', nodeType: 'file' });
    expect(h.fail).toHaveBeenCalledOnce();
    expect(h.fail).toHaveBeenCalledWith('Could not delete "notes.md"', expect.objectContaining({ message: 'EBUSY: resource busy' }));
    expect(h.tree.children!.some(c => c.name === 'notes.md')).toBe(true);
    expect(h.tree.children!.some(c => c.name === 'docs')).toBe(false);
  });

});

// reveal

describe('reveal', () => {

  it('reveals the path in the OS file manager + emits onreveal', async () => {
    const h = setup();
    await h.cmds.reveal({ nodePath: '/vault/notes.md', nodeType: 'file' });
    expect(h.reveal).toHaveBeenCalledWith('/vault/notes.md');
    expect(h.cb.onreveal).toHaveBeenCalledWith({ path: '/vault/notes.md' });
  });

  it('success: a clean reveal tells the user nothing', async () => {
    const h = setup();
    await h.cmds.reveal({ nodePath: '/vault/notes.md', nodeType: 'file' });
    expect(h.fail).not.toHaveBeenCalled();
  });

  it('failure: a failed reveal toasts with the original error', async () => {
    const h = setup();
    h.reveal.mockRejectedValueOnce(new Error('no file manager'));
    await expect(h.cmds.reveal({ nodePath: '/vault/docs', nodeType: 'folder' })).resolves.toBeUndefined();
    expect(h.fail).toHaveBeenCalledWith('Could not reveal "docs"', expect.objectContaining({ message: 'no file manager' }));
    expect(h.cb.onreveal).not.toHaveBeenCalled();
  });

});
