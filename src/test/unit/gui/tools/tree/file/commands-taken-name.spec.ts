/**
 * a drop into a folder that already holds an item of that name asks the taken-name dialog, as
 * New File and rename do, and each answer settles the move: Open existing opens the occupant,
 * Overwrite removes it and moves the item in, Pick another name moves the item in under the
 * name typed, Abort moves nothing. A name typed that the vault holds elsewhere asks again,
 * naming that file. A drop into the item's own folder changes nothing and says nothing
 */
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import { get } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';

import type { NameRequest } from '$lib/gui/interact/confirm';
import type { NameConflict } from '$lib/gui/interact/name-conflict';
import { createFileCommands } from '$lib/gui/tools/tree/file/commands';
import type { FileCommands, FileCommandDeps } from '$lib/gui/tools/tree/file/commands';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { findNodeByPath } from '$lib/gui/tools/tree/file/utils';

interface AskRequest {
  type: string;
  title: string;
  message: string;
  actions: { label: string; value: string; variant?: string }[];
}

interface Rig {
  cmds: FileCommands;
  tree: FileSystemNode;
  treeState: FileTreeState;
  renameFile: Mock<(oldPath: string, newPath: string, opts: { replace: boolean }) => Promise<void>>;
  ask: Mock<(req: AskRequest) => Promise<string>>;
  askName: Mock<(req: NameRequest) => Promise<string | null>>;
  overwriteOccupant: Mock<(conflict: NameConflict) => Promise<boolean>>;
  replaced: Mock<(occupant: string, landed: string) => Promise<void>>;
  onopen: Mock<(detail: { path: string; name: string; content: string; newTab?: boolean }) => void>;
  fail: Mock<(title: string, error: unknown) => void>;
}

interface RigOpts {
  /** what the user answers each dialog, in order; 'cancel' (a dismiss) once they run out */
  answers?: string[];
  /** what the user types into each name input, in order; null (Cancel) once they run out */
  names?: (string | null)[];
  /** the "Name already in use" answer chosen in settings; 'ask' when unset */
  preset?: string;
  /** false: the occupant could not be removed (the user was told) */
  overwrites?: boolean;
}

function rig(opts: RigOpts = {}): Rig {
  const tree: FileSystemNode = {
    path: '/vault',
    name: 'vault',
    type: 'folder',
    expanded: true,
    children: [
      { path: '/vault/box', name: 'box', type: 'folder', expanded: false, children: [] },
      { path: '/vault/docs', name: 'docs', type: 'folder', expanded: true, children: [
        { path: '/vault/docs/box', name: 'box', type: 'folder', expanded: false, children: [] },
        { path: '/vault/docs/readme.md', name: 'readme.md', type: 'file' },
        { path: '/vault/docs/taken.md', name: 'taken.md', type: 'file' },
      ] },
      { path: '/vault/readme.md', name: 'readme.md', type: 'file' },
      { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
    ],
  };
  const answers: string[] = [...(opts.answers ?? [])];
  const names: (string | null)[] = [...(opts.names ?? [])];
  const renameFile: Mock<(oldPath: string, newPath: string, opts: { replace: boolean }) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const ask: Mock<(req: AskRequest) => Promise<string>> = vi.fn(async (): Promise<string> => answers.shift() ?? 'cancel');
  const askName: Mock<(req: NameRequest) => Promise<string | null>> = vi.fn(async (): Promise<string | null> => names.shift() ?? null);
  const overwriteOccupant: Mock<(conflict: NameConflict) => Promise<boolean>> = vi.fn(async (): Promise<boolean> => opts.overwrites ?? true);
  const replaced: Mock<(occupant: string, landed: string) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const onopen: Mock<(detail: { path: string; name: string; content: string; newTab?: boolean }) => void> = vi.fn();
  const fail: Mock<(title: string, error: unknown) => void> = vi.fn();
  const treeState: FileTreeState = createFileTreeState();
  const deps: FileCommandDeps = {
    coordFs: {
      createDir: async (): Promise<void> => {},
      writeTextFile: async (): Promise<void> => {},
      renameFile,
      removeFile: async (): Promise<void> => {},
      removeDir: async (): Promise<void> => {},
    },
    rawFs: {
      writeBinaryFile: async (): Promise<void> => {},
      renameFile: async (): Promise<void> => {},
      removeFile: async (): Promise<void> => {},
      exists: async (): Promise<boolean> => false,
    },
    takenName: async (): Promise<null> => null,
    syncExternal: async (): Promise<number> => 0,
    path: {
      join: async (...parts: string[]): Promise<string> => parts.join('/'),
      dirname: async (p: string): Promise<string> => p.split('/').slice(0, -1).join('/'),
    },
    createDoc: async (): Promise<null> => null,
    read: async (uri: string): Promise<{ content: string }> => ({ content: `bytes of ${uri}` }),
    reveal: async (): Promise<void> => {},
    confirm: { ask, askName, nameConflictDefault: (): string => opts.preset ?? 'ask' },
    delDest: (): synthesis.DelDest => 'trash',
    unsavedAt: (): string[] => [],
    overwriteOccupant,
    replaced,
    fail,
    treeState,
    getTree: (): FileSystemNode => tree,
    invalidate: (): void => {},
    genId: (): string => 'fe-test',
    callbacks: { onopen },
  };
  return { cmds: createFileCommands(deps), tree, treeState, renameFile, ask, askName, overwriteOccupant, replaced, onopen, fail };
}

/** where the dropped row sits, as the drag reports it */
const ROW_RECT: DOMRect = { left: 1, top: 2, bottom: 3 } as DOMRect;

/** the button labels of the nth dialog asked (0-based) */
function labels(r: Rig, n: number): string[] {
  return r.ask.mock.calls[n][0].actions.map((a: { label: string }): string => a.label);
}

/** the rows under a folder as the tree holds them, each as name@path, sorted */
function rows(r: Rig, folder: string): string[] {
  const node: FileSystemNode | null = findNodeByPath(r.tree, folder);
  return (node?.children ?? []).map((c: FileSystemNode): string => `${c.name}@${c.path}`).sort();
}

describe('performMove into a folder that holds the name', () => {

  it('happy path: a drop into a folder without the name moves the item there', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' });
    expect(r.renameFile).toHaveBeenCalledWith('/vault/notes.md', '/vault/docs/notes.md', { replace: false });
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('happy path: a drop into a folder without the name asks nothing', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault/docs' });
    expect(r.ask).not.toHaveBeenCalled();
  });

  it('edge case: a drop into the item\'s own folder moves nothing and says nothing', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault' });
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('edge case: a drop into the item\'s own folder asks nothing', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/notes.md', targetPath: '/vault' });
    expect(r.ask).not.toHaveBeenCalled();
  });

  it('warning: a file dropped on a taken name asks the taken-name dialog with the file answers', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.ask).toHaveBeenCalledTimes(1);
    expect(r.ask.mock.calls[0][0].type).toBe('name-conflict');
    expect(r.ask.mock.calls[0][0].message).toBe('A file named "readme" already exists at /vault/docs/readme.md. Overwrite moves that file to the trash.');
    expect(labels(r, 0)).toStrictEqual(['Open existing', 'Pick another name', 'Overwrite', 'Abort']);
  });

  it('warning: a folder dropped on a taken name asks the dialog with the folder answers (no Open existing)', async () => {
    const r: Rig = rig();
    await r.cmds.performMove({ sourcePath: '/vault/box', targetPath: '/vault/docs' });
    expect(r.ask.mock.calls[0][0].message).toBe('A folder named "box" already exists at /vault/docs/box. Overwrite moves that folder and everything in it to the trash.');
    expect(labels(r, 0)).toStrictEqual(['Pick another name', 'Overwrite', 'Abort']);
  });

  it('warning: Abort moves nothing and tells the user nothing more', async () => {
    const r: Rig = rig({ answers: ['abort'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.overwriteOccupant).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
    expect(rows(r, '/vault/docs')).toStrictEqual(['box@/vault/docs/box', 'readme.md@/vault/docs/readme.md', 'taken.md@/vault/docs/taken.md']);
  });

  it('warning: a dismissed dialog moves nothing', async () => {
    const r: Rig = rig({ answers: ['cancel'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('warning: Open existing opens the file holding the name and moves nothing', async () => {
    const r: Rig = rig({ answers: ['open'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.onopen).toHaveBeenCalledWith({ path: '/vault/docs/readme.md', name: 'readme.md', content: 'bytes of /vault/docs/readme.md', newTab: undefined });
    expect(r.renameFile).not.toHaveBeenCalled();
  });

  it('warning: Overwrite removes the file holding the name, then moves the item in', async () => {
    const r: Rig = rig({ answers: ['overwrite'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.overwriteOccupant).toHaveBeenCalledWith({ filename: 'readme', existingUri: '/vault/docs/readme.md', folder: false }, { as: 'uri' });
    expect(r.renameFile).toHaveBeenCalledWith('/vault/readme.md', '/vault/docs/readme.md', { replace: false });
    expect(r.overwriteOccupant.mock.invocationCallOrder[0]).toBeLessThan(r.renameFile.mock.invocationCallOrder[0]);
  });

  it('warning: after Overwrite the folder shows the moved item once, at its new path', async () => {
    const r: Rig = rig({ answers: ['overwrite'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(rows(r, '/vault/docs')).toStrictEqual(['box@/vault/docs/box', 'readme.md@/vault/docs/readme.md', 'taken.md@/vault/docs/taken.md']);
    expect(rows(r, '/vault')).toStrictEqual(['box@/vault/box', 'docs@/vault/docs', 'notes.md@/vault/notes.md']);
  });

  it('warning: Overwrite of a folder holding the name removes it as a folder', async () => {
    const r: Rig = rig({ answers: ['overwrite'] });
    await r.cmds.performMove({ sourcePath: '/vault/box', targetPath: '/vault/docs' });
    expect(r.overwriteOccupant).toHaveBeenCalledWith({ filename: 'box', existingUri: '/vault/docs/box', folder: true }, { as: 'uri' });
    expect(r.renameFile).toHaveBeenCalledWith('/vault/box', '/vault/docs/box', { replace: false });
  });

  it('warning: once the move lands, the overwritten file\'s clean tabs follow to the moved item', async () => {
    const r: Rig = rig({ answers: ['overwrite'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.replaced).toHaveBeenCalledWith('/vault/docs/readme.md', '/vault/docs/readme.md');
    expect(r.renameFile.mock.invocationCallOrder[0]).toBeLessThan(r.replaced.mock.invocationCallOrder[0]);
  });

  it('error: an Overwrite that fails follows no tab', async () => {
    const r: Rig = rig({ answers: ['overwrite'], overwrites: false });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.replaced).not.toHaveBeenCalled();
  });

  it('error: an Overwrite whose move then fails follows no tab (the move told the user)', async () => {
    const r: Rig = rig({ answers: ['overwrite'] });
    r.renameFile.mockRejectedValueOnce(new Error('EACCES'));
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.fail).toHaveBeenCalledTimes(1);
    expect(r.replaced).not.toHaveBeenCalled();
  });

  it('error: an Overwrite that fails moves nothing (the overwrite already told the user)', async () => {
    const r: Rig = rig({ answers: ['overwrite'], overwrites: false });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('warning: Pick another name asks for a name, prefilled with the item\'s name', async () => {
    const r: Rig = rig({ answers: ['alter'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.askName).toHaveBeenCalledWith(expect.objectContaining({ value: 'readme.md' }));
  });

  it('warning: the name input\'s button says Move, since the name typed moves the item', async () => {
    const r: Rig = rig({ answers: ['alter'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.askName).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pick another name', label: 'Move' }));
  });

  it('warning: Pick another name moves the item in under the name typed, in one move', async () => {
    const r: Rig = rig({ answers: ['alter'], names: ['readme-old.md'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).toHaveBeenCalledTimes(1);
    expect(r.renameFile).toHaveBeenCalledWith('/vault/readme.md', '/vault/docs/readme-old.md', { replace: false });
    expect(rows(r, '/vault/docs')).toContain('readme-old.md@/vault/docs/readme-old.md');
    expect(rows(r, '/vault/docs')).toContain('readme.md@/vault/docs/readme.md');
  });

  it('warning: Pick another name keeps a note a note when the name typed has no extension', async () => {
    const r: Rig = rig({ answers: ['alter'], names: ['readme-old'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).toHaveBeenCalledWith('/vault/readme.md', '/vault/docs/readme-old.md', { replace: false });
  });

  it('warning: a name typed that the folder also holds asks the dialog again', async () => {
    const r: Rig = rig({ answers: ['alter', 'abort'], names: ['taken.md'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.ask).toHaveBeenCalledTimes(2);
    expect(r.ask.mock.calls[1][0].message).toBe('A file named "taken" already exists at /vault/docs/taken.md. Overwrite moves that file to the trash.');
    expect(r.renameFile).not.toHaveBeenCalled();
  });

  it('warning: a Cancel on the name input moves nothing', async () => {
    const r: Rig = rig({ answers: ['alter'], names: [null] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('warning: an answer chosen in settings settles the drop without asking', async () => {
    const r: Rig = rig({ preset: 'overwrite' });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.ask).not.toHaveBeenCalled();
    expect(r.renameFile).toHaveBeenCalledWith('/vault/readme.md', '/vault/docs/readme.md', { replace: false });
  });

  it('warning: with Abort chosen in settings, a drop onto a taken name says why at the dropped row, and moves nothing', async () => {
    const r: Rig = rig({ preset: 'abort' });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs', rect: ROW_RECT });
    expect(get(r.treeState.refusedHint)).toEqual({ text: 'name exists, not moved', rect: ROW_RECT });
    expect(r.ask).not.toHaveBeenCalled();
    expect(r.renameFile).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('warning: Abort chosen in the dialog flashes nothing: the dialog already said why', async () => {
    const r: Rig = rig({ answers: ['abort'] });
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs', rect: ROW_RECT });
    expect(get(r.treeState.refusedHint)).toBeNull();
  });

  it('error: a move that fails after the answer tells the user which item', async () => {
    const r: Rig = rig({ answers: ['alter'], names: ['readme-old.md'] });
    r.renameFile.mockRejectedValueOnce(new Error('EXDEV: cross-device move'));
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.fail).toHaveBeenCalledWith('Could not move "readme.md"', expect.objectContaining({ message: 'EXDEV: cross-device move' }));
  });

  it('error: a move that fails after the answer asks nothing more', async () => {
    const r: Rig = rig({ answers: ['alter'], names: ['readme-old.md'] });
    r.renameFile.mockRejectedValueOnce(new Error('EXDEV: cross-device move'));
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.ask).toHaveBeenCalledTimes(1);
    expect(r.renameFile).toHaveBeenCalledTimes(1);
  });

});

describe('performMove under a name the vault holds elsewhere', () => {

  /** the move command refuses the name typed: another folder holds a note of that name */
  const ELSEWHERE: synthesis.DuplicateFilenameError =
    new synthesis.DuplicateFilenameError('elsewhere', '/vault/box/elsewhere.md', '/vault/docs/elsewhere.md');

  it('warning: Pick another name onto a name taken elsewhere asks the dialog again, naming that file', async () => {
    const r: Rig = rig({ answers: ['alter', 'abort'], names: ['elsewhere.md'] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.ask).toHaveBeenCalledTimes(2);
    expect(r.ask.mock.calls[1][0].message).toBe('A file named "elsewhere" already exists at /vault/box/elsewhere.md. Overwrite moves that file to the trash.');
    expect(labels(r, 1)).toStrictEqual(['Open existing', 'Pick another name', 'Overwrite', 'Abort']);
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('happy path: a second pick that is free moves the note in under it', async () => {
    const r: Rig = rig({ answers: ['alter', 'alter'], names: ['elsewhere.md', 'free.md'] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).toHaveBeenCalledTimes(2);
    expect(r.renameFile).toHaveBeenLastCalledWith('/vault/readme.md', '/vault/docs/free.md', { replace: false });
    expect(rows(r, '/vault/docs')).toStrictEqual(['box@/vault/docs/box', 'free.md@/vault/docs/free.md', 'readme.md@/vault/docs/readme.md', 'taken.md@/vault/docs/taken.md']);
    expect(rows(r, '/vault')).toStrictEqual(['box@/vault/box', 'docs@/vault/docs', 'notes.md@/vault/notes.md']);
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('warning: Open existing in the dialog asked again opens the file holding the name, and moves nothing', async () => {
    const r: Rig = rig({ answers: ['alter', 'open'], names: ['elsewhere.md'] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.onopen).toHaveBeenCalledWith({ path: '/vault/box/elsewhere.md', name: 'elsewhere.md', content: 'bytes of /vault/box/elsewhere.md', newTab: undefined });
    expect(r.renameFile).toHaveBeenCalledTimes(1);
  });

  it('warning: Overwrite in the dialog asked again removes the file holding the name, at its path, then moves the note in', async () => {
    const r: Rig = rig({ answers: ['alter', 'overwrite'], names: ['elsewhere.md'] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.overwriteOccupant).toHaveBeenCalledWith({ filename: 'elsewhere', existingUri: '/vault/box/elsewhere.md' }, { as: 'uri' });
    expect(r.renameFile).toHaveBeenCalledTimes(2);
    expect(r.renameFile).toHaveBeenLastCalledWith('/vault/readme.md', '/vault/docs/elsewhere.md', { replace: false });
  });

  it('warning: Overwrite in the dialog asked again: the overwritten file\'s clean tabs follow to the note at its new path', async () => {
    const r: Rig = rig({ answers: ['alter', 'overwrite'], names: ['elsewhere.md'] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.replaced).toHaveBeenCalledWith('/vault/box/elsewhere.md', '/vault/docs/elsewhere.md');
  });

  it('warning: Cancel on the name input asked again moves nothing', async () => {
    const r: Rig = rig({ answers: ['alter', 'alter'], names: ['elsewhere.md', null] });
    r.renameFile.mockRejectedValueOnce(ELSEWHERE);
    await r.cmds.performMove({ sourcePath: '/vault/readme.md', targetPath: '/vault/docs' });
    expect(r.renameFile).toHaveBeenCalledTimes(1);
    expect(r.fail).not.toHaveBeenCalled();
  });

});
