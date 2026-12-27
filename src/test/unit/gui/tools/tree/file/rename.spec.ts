/**
 * createTreeRename: what a file tree rename applies to the vault. A markdown file kept
 * markdown renames by name (the rename command); a folder, a non-markdown file and a type
 * change rename by address (the move command), the type change confirmed first. A taken
 * name goes through the shared conflict dialog, whose answer the tree settles
 */
import { describe, it, expect, vi } from 'vitest';

import * as synthesis from '@wikibonsai/synth-core';

import { createTreeRename } from '$lib/gui/tools/tree/file/rename';
import type { RenameOutcome, TreeRenameDeps } from '$lib/gui/tools/tree/file/rename';
import type { RenameDetail } from '$lib/gui/tools/tree/file/types';

interface Harness {
  rename: (detail: RenameDetail) => Promise<RenameOutcome>;
  cmdRename: ReturnType<typeof vi.fn>;
  cmdMove: ReturnType<typeof vi.fn>;
  ask: ReturnType<typeof vi.fn>;
  openExisting: ReturnType<typeof vi.fn>;
  overwrite: ReturnType<typeof vi.fn>;
  replaced: ReturnType<typeof vi.fn>;
  notify: ReturnType<typeof vi.fn>;
}

function setup(opts: { choice?: string; conflictDefault?: string; refused?: boolean } = {}): Harness {
  const cmdRename = vi.fn().mockResolvedValue({ renames: [], changed: [], status: 'renamed' });
  const cmdMove = vi.fn().mockResolvedValue({ moves: [], changed: [] });
  const ask = vi.fn().mockResolvedValue(opts.choice ?? 'cancel');
  const openExisting = vi.fn().mockResolvedValue(undefined);
  const overwrite = vi.fn().mockResolvedValue(true);
  const replaced = vi.fn().mockResolvedValue(undefined);
  const notify = vi.fn();
  const deps: TreeRenameDeps = {
    cmd: { rename: cmdRename, move: cmdMove },
    indexReady: (): boolean => !(opts.refused ?? false),
    confirm: { ask, nameConflictDefault: (): string => opts.conflictDefault ?? 'ask' },
    openExisting,
    isFolder: vi.fn().mockResolvedValue(false),
    overwrite,
    replaced,
    notify,
  };
  return { rename: createTreeRename(deps), cmdRename, cmdMove, ask, openExisting, overwrite, replaced, notify };
}

/** a rename of notes.md as the tree emits it */
function note(overrides: Partial<RenameDetail> = {}): RenameDetail {
  return { oldPath: '/vault/notes.md', newPath: '/vault/renamed.md', newName: 'renamed.md', type: 'file', ...overrides };
}

const NOTE: RenameDetail = note();

describe('createTreeRename: which command a rename takes', () => {

  it('happy path: a markdown file kept markdown renames by name', async () => {
    const h: Harness = setup();
    await expect(h.rename(NOTE)).resolves.toBe(true);
    expect(h.cmdRename).toHaveBeenCalledWith('notes', 'renamed');
    expect(h.cmdMove).not.toHaveBeenCalled();
  });

  it('happy path: a bare new name keeps the file markdown and renames by name', async () => {
    const h: Harness = setup();
    await expect(h.rename({ ...NOTE, newPath: '/vault/renamed', newName: 'renamed' })).resolves.toBe(true);
    expect(h.cmdRename).toHaveBeenCalledWith('notes', 'renamed');
  });

  it('happy path: a folder renames by address', async () => {
    const h: Harness = setup();
    await expect(h.rename(note({ oldPath: '/vault/box', newPath: '/vault/crate', newName: 'crate', type: 'folder' }))).resolves.toBe(true);
    expect(h.cmdMove).toHaveBeenCalledWith('/vault/box', '/vault/crate');
    expect(h.ask).not.toHaveBeenCalled();
  });

  it('happy path: a non-markdown file renames by address', async () => {
    const h: Harness = setup();
    await expect(h.rename(note({ oldPath: '/vault/pic.png', newPath: '/vault/photo.png', newName: 'photo.png', type: 'file' }))).resolves.toBe(true);
    expect(h.cmdMove).toHaveBeenCalledWith('/vault/pic.png', '/vault/photo.png');
    expect(h.ask).not.toHaveBeenCalled();
  });

  it('happy path: a confirmed type change renames by address, keeping the typed extension', async () => {
    const h: Harness = setup({ choice: 'change' });
    await expect(h.rename({ ...NOTE, newPath: '/vault/notes.txt', newName: 'notes.txt' })).resolves.toBe(true);
    expect(h.ask).toHaveBeenCalledWith(expect.objectContaining({ type: 'file-ext-change' }));
    expect(h.cmdMove).toHaveBeenCalledWith('/vault/notes.md', '/vault/notes.txt');
    expect(h.cmdRename).not.toHaveBeenCalled();
  });

  it('edge case: a declined type change applies nothing and answers false', async () => {
    const h: Harness = setup({ choice: 'cancel' });
    await expect(h.rename({ ...NOTE, newPath: '/vault/notes.txt', newName: 'notes.txt' })).resolves.toBe(false);
    expect(h.cmdMove).not.toHaveBeenCalled();
    expect(h.cmdRename).not.toHaveBeenCalled();
  });

  it('edge case: a clean markdown rename tells the user nothing', async () => {
    const h: Harness = setup();
    await h.rename(NOTE);
    expect(h.notify).not.toHaveBeenCalled();
  });

});

describe('createTreeRename: while the index is refused', () => {

  it('happy path: a markdown rename moves by address, with no link ripple', async () => {
    const h: Harness = setup({ refused: true });
    await expect(h.rename(NOTE)).resolves.toBe(true);
    expect(h.cmdMove).toHaveBeenCalledWith('/vault/notes.md', '/vault/renamed.md');
    expect(h.cmdRename).not.toHaveBeenCalled();
  });

  it('warning: a markdown rename tells the user its links stayed as they were', async () => {
    const h: Harness = setup({ refused: true });
    await h.rename(NOTE);
    expect(h.notify).toHaveBeenCalledWith(
      'Links to "notes" were not updated',
      '"notes.md" was renamed to "renamed.md", but links to it stay as they were: the index is refused while two files share a name.',
    );
  });

  it('edge case: a folder rename moves by address as always, with no notice', async () => {
    const h: Harness = setup({ refused: true });
    await expect(h.rename(note({ oldPath: '/vault/box', newPath: '/vault/crate', newName: 'crate', type: 'folder' }))).resolves.toBe(true);
    expect(h.cmdMove).toHaveBeenCalledWith('/vault/box', '/vault/crate');
    expect(h.notify).not.toHaveBeenCalled();
  });

  it('error: a move the refused index turns down rejects with its reason, and says nothing else', async () => {
    const h: Harness = setup({ refused: true });
    h.cmdMove.mockRejectedValueOnce(new Error('the index is refused: duplicate filenames'));
    await expect(h.rename(NOTE)).rejects.toThrow('the index is refused: duplicate filenames');
    expect(h.notify).not.toHaveBeenCalled();
  });

});

describe('createTreeRename: a taken name', () => {

  const taken: synthesis.DuplicateFilenameError = new synthesis.DuplicateFilenameError('renamed', '/vault/a/renamed.md', '/vault/renamed.md');

  it('happy path: "Open existing" opens the occupant and answers false', async () => {
    const h: Harness = setup({ choice: 'open' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe(false);
    expect(h.openExisting).toHaveBeenCalledWith('/vault/a/renamed.md');
  });

  it('happy path: "Pick another name" answers retry', async () => {
    const h: Harness = setup({ choice: 'alter' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe('retry');
  });

  it('happy path: "Overwrite" removes the occupant, then renames', async () => {
    const h: Harness = setup({ choice: 'overwrite' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe(true);
    expect(h.overwrite).toHaveBeenCalledWith(taken);
    expect(h.cmdRename).toHaveBeenCalledTimes(2);
  });

  it('happy path: after "Overwrite", the occupant\'s clean tabs follow to the renamed file', async () => {
    const h: Harness = setup({ choice: 'overwrite' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe(true);
    expect(h.replaced).toHaveBeenCalledWith(taken.existingUri, '/vault/renamed.md');
    expect(h.cmdRename.mock.invocationCallOrder[1]).toBeLessThan(h.replaced.mock.invocationCallOrder[0]);
  });

  it('error: a failed overwrite follows no tab', async () => {
    const h: Harness = setup({ choice: 'overwrite' });
    h.cmdRename.mockRejectedValueOnce(taken);
    h.overwrite.mockResolvedValueOnce(false);
    await expect(h.rename(NOTE)).resolves.toBe(false);
    expect(h.replaced).not.toHaveBeenCalled();
  });

  it('edge case: "Abort" answers false', async () => {
    const h: Harness = setup({ choice: 'abort' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe(false);
    expect(h.cmdRename).toHaveBeenCalledTimes(1);
  });

  it('warning: the abort setting skips the dialog and answers refused', async () => {
    const h: Harness = setup({ conflictDefault: 'abort' });
    h.cmdRename.mockRejectedValueOnce(taken);
    await expect(h.rename(NOTE)).resolves.toBe('refused');
    expect(h.ask).not.toHaveBeenCalled();
  });

  it('error: a failed overwrite (the user was told) answers false without renaming', async () => {
    const h: Harness = setup({ choice: 'overwrite' });
    h.cmdRename.mockRejectedValueOnce(taken);
    h.overwrite.mockResolvedValueOnce(false);
    await expect(h.rename(NOTE)).resolves.toBe(false);
    expect(h.cmdRename).toHaveBeenCalledTimes(1);
  });

  it('error: any other refusal rejects with the original error', async () => {
    const h: Harness = setup();
    h.cmdRename.mockRejectedValueOnce(new Error('rename: "notes" is not a valid name'));
    await expect(h.rename(NOTE)).rejects.toThrow('rename: "notes" is not a valid name');
    expect(h.ask).not.toHaveBeenCalled();
  });

});
