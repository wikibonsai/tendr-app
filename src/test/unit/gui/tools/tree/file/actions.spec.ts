import { describe, it, expect, vi } from 'vitest';

import * as synthesis from '@wikibonsai/synth-core';

import { copyToDisk, createOnDisk, moveOnDisk, deleteFromDisk, coordFsAdapter } from '$lib/gui/tools/tree/file/actions';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

function mockFileOps() {
  return { create: vi.fn().mockResolvedValue(undefined) };
}

function mockCmd() {
  return {
    move: vi.fn().mockResolvedValue({ moves: [], changed: [] }),
    delete: vi.fn().mockResolvedValue({ name: 'a', uri: '/vault/a.md' }),
  };
}

// regression (same class as the zombie-nav bug): FileTree did raw UNMARKED disk
// ops (fs.writeTextFile / renameFile / removeFile), so the file watcher saw them as
// external changes. The coordinated adapter routes creates through fileOps and moves and
// deletes through the commands (marked writes + one index update); createDir stays raw.
describe('coordFsAdapter — routes vault mutations through FileOps and the commands', () => {

  it('writeTextFile → fileOps.create (not a raw write)', async () => {
    const raw = mockFs(); const ops = mockFileOps();
    await coordFsAdapter(raw, ops, mockCmd()).writeTextFile('/vault/a.md', '');
    expect(ops.create).toHaveBeenCalledWith('/vault/a.md', { content: '' });
    expect(raw.writeTextFile).not.toHaveBeenCalled();
  });

  it('removeFile → cmd.delete by uri', async () => {
    const raw = mockFs(); const cmd = mockCmd();
    await coordFsAdapter(raw, mockFileOps(), cmd).removeFile('/vault/a.md');
    expect(cmd.delete.mock.calls).toEqual([['/vault/a.md', { as: 'uri' }]]);
    expect(raw.removeFile).not.toHaveBeenCalled();
  });

  it('removeDir → cmd.delete as a folder (one item, everything under it)', async () => {
    const raw = mockFs(); const cmd = mockCmd();
    await coordFsAdapter(raw, mockFileOps(), cmd).removeDir('/vault/dir', { recursive: true });
    expect(cmd.delete.mock.calls).toEqual([['/vault/dir', { as: 'uri', recursive: true }]]);
    expect(raw.removeDir).not.toHaveBeenCalled();
  });

  it('removeFile and removeDir reject when the delete command refuses', async () => {
    const cmd = mockCmd();
    cmd.delete.mockRejectedValueOnce(new Error('delete: no file at /vault/a.md'));
    cmd.delete.mockRejectedValueOnce(new Error('delete: /vault/dir is a file'));
    const fs = coordFsAdapter(mockFs(), mockFileOps(), cmd);
    await expect(fs.removeFile('/vault/a.md')).rejects.toThrow('no file at');
    await expect(fs.removeDir('/vault/dir', { recursive: true })).rejects.toThrow('is a file');
  });

  it('renameFile → cmd.move', async () => {
    const raw = mockFs(); const cmd = mockCmd();
    await coordFsAdapter(raw, mockFileOps(), cmd).renameFile('/vault/a.md', '/vault/b.md', { replace: false });
    expect(cmd.move).toHaveBeenCalledWith('/vault/a.md', '/vault/b.md');
    expect(raw.renameFile).not.toHaveBeenCalled();
  });

  it('renameFile rejects when the move command refuses', async () => {
    const cmd = mockCmd();
    cmd.move.mockRejectedValueOnce(new Error('could not save /vault/a.md: disk full'));
    await expect(coordFsAdapter(mockFs(), mockFileOps(), cmd).renameFile('/vault/a.md', '/vault/b.md', { replace: false }))
      .rejects.toThrow('could not save');
  });

  it('keeps createDir raw (an empty dir is not indexed)', async () => {
    const raw = mockFs(); const ops = mockFileOps();
    const fs = coordFsAdapter(raw, ops, mockCmd());
    await fs.createDir('/vault/dir', { recursive: true });
    expect(raw.createDir).toHaveBeenCalledWith('/vault/dir', { recursive: true });
    expect(ops.create).not.toHaveBeenCalled();
  });

});

function mockFs() {
  return {
    createDir: vi.fn().mockResolvedValue(undefined),
    writeTextFile: vi.fn().mockResolvedValue(undefined),
    renameFile: vi.fn().mockResolvedValue(undefined),
    removeFile: vi.fn().mockResolvedValue(undefined),
    removeDir: vi.fn().mockResolvedValue(undefined),
  };
}

function mockCopyFs() {
  return {
    writeBinaryFile: vi.fn().mockResolvedValue(undefined),
    renameFile: vi.fn().mockResolvedValue(undefined),
    removeFile: vi.fn().mockResolvedValue(undefined),
    exists: vi.fn().mockResolvedValue(false),
  };
}

function mockPath() {
  return {
    join: vi.fn(async (...parts: string[]) => parts.join('/')),
    dirname: vi.fn(async (p: string) => p.split('/').slice(0, -1).join('/')),
  };
}

/** a tree as a listing builds it: the vault root alone, no folders */
function makeRootOnly(): FileSystemNode {
  return { path: '/vault', name: 'vault', type: 'folder', expanded: true, children: [
    { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
  ]};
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

// createOnDisk

describe('createOnDisk', () => {

  it('creates a file in a folder', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await createOnDisk(fs, path, () => tree, '/vault/docs', 'new.md', 'file');
    expect(result).not.toBeNull();
    expect(result!.absPath).toBe('/vault/docs/new.md');
    expect(fs.writeTextFile).toHaveBeenCalledWith('/vault/docs/new.md', '');
    // node should be in tree
    const docs = tree.children![0];
    expect(docs.children!.some(c => c.name === 'new.md')).toBe(true);
  });

  it('creates a folder', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await createOnDisk(fs, path, () => tree, '/vault', 'src', 'folder');
    expect(result).not.toBeNull();
    expect(fs.createDir).toHaveBeenCalledWith('/vault/src', { recursive: true });
    expect(tree.children!.some(c => c.name === 'src' && c.type === 'folder')).toBe(true);
  });

  it('returns null for missing parent', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await createOnDisk(fs, path, () => tree, '/nonexistent', 'file.md', 'file');
    expect(result).toBeNull();
  });

  it('scaffolds a .md file via createDoc (doctype match) at the chosen folder, not an empty write', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const createDoc = vi.fn(async () => ({ path: '/vault/docs/i.foo.md', filename: 'i.foo' }));
    const result = await createOnDisk(fs, path, () => tree, '/vault/docs', 'i.foo.md', 'file', undefined, createDoc);
    expect(result!.absPath).toBe('/vault/docs/i.foo.md');
    expect(createDoc).toHaveBeenCalledWith('i.foo', { parentDir: '/vault/docs' });
    expect(fs.writeTextFile).not.toHaveBeenCalled();   // createDoc already wrote (scaffolded)
    const docs = tree.children![0];
    expect(docs.children!.some(c => c.name === 'i.foo.md')).toBe(true);
  });

  it('falls back to an empty write when createDoc finds no doctype match (null)', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const createDoc = vi.fn(async () => null);
    await createOnDisk(fs, path, () => tree, '/vault/docs', 'plain.md', 'file', undefined, createDoc);
    expect(createDoc).toHaveBeenCalledWith('plain', { parentDir: '/vault/docs' });
    expect(fs.writeTextFile).toHaveBeenCalledWith('/vault/docs/plain.md', '');
  });

  // the create-dup bug: createOnDisk used to swallow this into null, so the new cell just
  // vanished. It must PROPAGATE so the caller can show the Open/Alter/Abort conflict modal.
  it('propagates DuplicateFilenameError from createDoc (does not swallow to null)', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const createDoc = vi.fn(async () => {
      throw new synthesis.DuplicateFilenameError('i.foo', '/vault/books/i.foo.md', '/vault/docs/i.foo.md');
    });
    await expect(createOnDisk(fs, path, () => tree, '/vault/docs', 'i.foo.md', 'file', undefined, createDoc))
      .rejects.toBeInstanceOf(synthesis.DuplicateFilenameError);
  });

  // the plain-disk failure branch (everything that is NOT a dup clash): the write
  // happens BEFORE the tree mutation, so a failure must never leave a node with no file.
  // the caller tells the user, so the original error must reach it
  it('a failed disk write rejects with the original error, and the tree model stays consistent (no node with no file)', async () => {
    const fs = mockFs();
    fs.writeTextFile.mockRejectedValueOnce(new Error('EACCES: /vault/docs/new.md'));
    const path = mockPath();
    const tree = makeTree();
    await expect(createOnDisk(fs, path, () => tree, '/vault/docs', 'new.md', 'file')).rejects.toThrow('EACCES: /vault/docs/new.md');
    const docs = tree.children![0];
    expect(docs.children!.some(c => c.name === 'new.md')).toBe(false);   // never entered the model
  });

  it('a failed createDir rejects, no folder node added', async () => {
    const fs = mockFs();
    fs.createDir.mockRejectedValueOnce(new Error('EROFS'));
    const path = mockPath();
    const tree = makeTree();
    await expect(createOnDisk(fs, path, () => tree, '/vault', 'src', 'folder')).rejects.toThrow('EROFS');
    expect(tree.children!.some(c => c.name === 'src')).toBe(false);
  });

  // a listing that lands during the disk write replaces the tree object the create started
  // with: the row joins the folder as the tree holds it AFTER the write
  it('the row lands in the tree a listing put in place during the write, not the one the create started with', async () => {
    const fs = mockFs();
    const path = mockPath();
    const stale = makeTree();
    const live = makeTree();
    let tree = stale;
    fs.writeTextFile.mockImplementationOnce(async () => { tree = live; });
    const result = await createOnDisk(fs, path, () => tree, '/vault/docs', 'new.md', 'file');
    expect(result).toStrictEqual({ absPath: '/vault/docs/new.md' });
    expect(live.children![0].children!.some(c => c.name === 'new.md')).toBe(true);
    expect(stale.children![0].children!.some(c => c.name === 'new.md')).toBe(false);
  });

  it('edge: the folder left the tree during the write: no row is added, the file is still made', async () => {
    const fs = mockFs();
    const path = mockPath();
    let tree = makeTree();
    fs.writeTextFile.mockImplementationOnce(async () => { tree = makeRootOnly(); });
    const result = await createOnDisk(fs, path, () => tree, '/vault/docs', 'new.md', 'file');
    expect(result).toStrictEqual({ absPath: '/vault/docs/new.md' });
    expect(tree.children!.map(c => c.name)).toStrictEqual(['notes.md']);
  });

  it('edge: a listing that already shows the new file adds no second row', async () => {
    const fs = mockFs();
    const path = mockPath();
    let tree = makeTree();
    fs.writeTextFile.mockImplementationOnce(async () => {
      tree = makeTree();
      tree.children![0].children!.push({ path: '/vault/docs/new.md', name: 'new.md', type: 'file' });
    });
    await createOnDisk(fs, path, () => tree, '/vault/docs', 'new.md', 'file');
    expect(tree.children![0].children!.filter(c => c.name === 'new.md')).toHaveLength(1);
  });

});

// moveOnDisk

describe('moveOnDisk', () => {

  it('moves a file to a folder', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault/docs');
    expect(result).not.toBeNull();
    expect(result!.newPath).toBe('/vault/docs/notes.md');
    // removed from root
    expect(tree.children!.some(c => c.name === 'notes.md')).toBe(false);
    // added to docs
    const docs = tree.children![0];
    expect(docs.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('returns null when moving to same location', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault');
    expect(result).toBeNull();
  });

  it('moves a file in under a new name in one rename: the row takes the name at its new path', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    tree.children!.push({ path: '/vault/readme.md', name: 'readme.md', type: 'file' });
    const result = await moveOnDisk(fs, path, () => tree, '/vault/readme.md', '/vault/docs', 'readme-old.md');
    expect(result).toStrictEqual({ newPath: '/vault/docs/readme-old.md' });
    expect(fs.renameFile).toHaveBeenCalledTimes(1);
    expect(fs.renameFile).toHaveBeenCalledWith('/vault/readme.md', '/vault/docs/readme-old.md', { replace: false });
    const docs = tree.children![0];
    expect(docs.children!.map(c => `${c.name}@${c.path}`).sort()).toStrictEqual(['readme-old.md@/vault/docs/readme-old.md', 'readme.md@/vault/docs/readme.md']);
  });

  it('returns null when the new name is taken in the folder', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    const result = await moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault/docs', 'readme.md');
    expect(result).toBeNull();
    expect(fs.renameFile).not.toHaveBeenCalled();
  });

  it('returns null when duplicate name exists', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    // add a readme.md to root
    tree.children!.push({ path: '/vault/readme.md', name: 'readme.md', type: 'file' });
    // try to move to docs which already has readme.md
    const result = await moveOnDisk(fs, path, () => tree, '/vault/readme.md', '/vault/docs');
    expect(result).toBeNull();
  });

  // the disk-failure branch: the rename happens BEFORE the model mutation, so a
  // failure must leave the node exactly where it was — no half-moved tree.
  it('a failed disk rename rejects with the original error, node stays at its old spot (model untouched)', async () => {
    const fs = mockFs();
    fs.renameFile.mockRejectedValueOnce(new Error('EXDEV: cross-device move'));
    const path = mockPath();
    const tree = makeTree();
    await expect(moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault/docs')).rejects.toThrow('EXDEV: cross-device move');
    expect(tree.children!.some(c => c.name === 'notes.md')).toBe(true);   // still at root
    const docs = tree.children![0];
    expect(docs.children!.some(c => c.name === 'notes.md')).toBe(false);  // never landed in docs
  });

  // a listing that lands during the rename replaces the tree object the move started with:
  // the row moves within the tree as it is held AFTER the rename
  it('the row moves within the tree a listing put in place during the rename, not the one the move started with', async () => {
    const fs = mockFs();
    const path = mockPath();
    const stale = makeTree();
    const live = makeTree();
    let tree = stale;
    fs.renameFile.mockImplementationOnce(async () => { tree = live; });
    const result = await moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault/docs');
    expect(result).toStrictEqual({ newPath: '/vault/docs/notes.md' });
    expect(live.children!.some(c => c.name === 'notes.md')).toBe(false);
    expect(live.children![0].children!.some(c => c.path === '/vault/docs/notes.md')).toBe(true);
    expect(stale.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('edge: the folder left the tree during the rename: the tree stays as listed, the result still names the new path', async () => {
    const fs = mockFs();
    const path = mockPath();
    let tree = makeTree();
    fs.renameFile.mockImplementationOnce(async () => { tree = makeRootOnly(); });
    const result = await moveOnDisk(fs, path, () => tree, '/vault/notes.md', '/vault/docs');
    expect(result).toStrictEqual({ newPath: '/vault/docs/notes.md' });
    expect(tree.children!.map(c => `${c.name}@${c.path}`)).toStrictEqual(['notes.md@/vault/notes.md']);
  });

});

// copyToDisk

describe('copyToDisk', () => {

  // a listing that lands during the disk write replaces the tree object the copy started
  // with: the row joins the folder as the tree holds it AFTER the write
  it('the row lands in the tree a listing put in place during the write, not the one the copy started with', async () => {
    const fs = mockCopyFs();
    const path = mockPath();
    const stale = makeTree();
    const live = makeTree();
    let tree = stale;
    fs.writeBinaryFile.mockImplementationOnce(async () => { tree = live; });
    const result = await copyToDisk(fs, path, () => tree, '/vault/docs', 'photo.png', new Uint8Array([1]));
    expect(result).toStrictEqual({ newPath: '/vault/docs/photo.png' });
    expect(live.children![0].children!.some(c => c.path === '/vault/docs/photo.png')).toBe(true);
    expect(stale.children![0].children!.some(c => c.name === 'photo.png')).toBe(false);
  });

  it('edge: the folder left the tree during the write: no row is added, the copy still lands', async () => {
    const fs = mockCopyFs();
    const path = mockPath();
    let tree = makeTree();
    fs.writeBinaryFile.mockImplementationOnce(async () => { tree = makeRootOnly(); });
    const result = await copyToDisk(fs, path, () => tree, '/vault/docs', 'photo.png', new Uint8Array([1]));
    expect(result).toStrictEqual({ newPath: '/vault/docs/photo.png' });
    expect(fs.renameFile).toHaveBeenCalledTimes(1);
    expect(tree.children!.map(c => c.name)).toStrictEqual(['notes.md']);
  });

});

// deleteFromDisk

describe('deleteFromDisk', () => {

  it('deletes a file', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    await deleteFromDisk(fs, path, () => tree, '/vault/notes.md', 'file');
    expect(fs.removeFile).toHaveBeenCalledWith('/vault/notes.md');
    expect(tree.children!.some(c => c.name === 'notes.md')).toBe(false);
  });

  it('deletes a folder in ONE op on the folder (the delete command lists what is under it)', async () => {
    const fs = mockFs();
    const path = mockPath();
    const tree = makeTree();
    await deleteFromDisk(fs, path, () => tree, '/vault/docs', 'folder');
    expect(fs.removeDir.mock.calls).toEqual([['/vault/docs', { recursive: true }]]);
    expect(fs.removeFile).not.toHaveBeenCalled();   // never file by file
    expect(tree.children!.some(c => c.name === 'docs')).toBe(false);
  });

  // removal happens BEFORE the model mutation, so a failed delete keeps the node visible:
  // the file still exists, the tree must say so. The caller tells the user (commands spec).
  it('failure: a failed disk delete rejects with the original error; the node stays in the tree', async () => {
    const fs = mockFs();
    fs.removeFile.mockRejectedValueOnce(new Error('EBUSY: file is locked'));
    const path = mockPath();
    const tree = makeTree();
    await expect(deleteFromDisk(fs, path, () => tree, '/vault/notes.md', 'file')).rejects.toThrow('EBUSY: file is locked');
    expect(tree.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('failure: a failed folder delete rejects with the original error; the folder stays in the tree', async () => {
    const fs = mockFs();
    fs.removeDir.mockRejectedValueOnce(new Error('EBUSY: file is locked'));
    const path = mockPath();
    const tree = makeTree();
    await expect(deleteFromDisk(fs, path, () => tree, '/vault/docs', 'folder')).rejects.toThrow('EBUSY: file is locked');
    expect(tree.children!.some(c => c.name === 'docs')).toBe(true);
  });

  // a listing that lands during the delete replaces the tree object the delete started with:
  // the row leaves the folder as the tree holds it AFTER the delete
  it('the row leaves the tree a listing put in place during the delete, not the one the delete started with', async () => {
    const fs = mockFs();
    const path = mockPath();
    const stale = makeTree();
    const live = makeTree();
    let tree = stale;
    fs.removeFile.mockImplementationOnce(async () => { tree = live; });
    await deleteFromDisk(fs, path, () => tree, '/vault/notes.md', 'file');
    expect(live.children!.some(c => c.name === 'notes.md')).toBe(false);
    expect(stale.children!.some(c => c.name === 'notes.md')).toBe(true);
  });

  it('edge: the parent folder left the tree during the delete: the tree stays as listed, the file is still removed', async () => {
    const fs = mockFs();
    const path = mockPath();
    let tree = makeTree();
    fs.removeFile.mockImplementationOnce(async () => { tree = makeRootOnly(); });
    await deleteFromDisk(fs, path, () => tree, '/vault/docs/readme.md', 'file');
    expect(fs.removeFile).toHaveBeenCalledWith('/vault/docs/readme.md');
    expect(tree.children!.map(c => c.name)).toStrictEqual(['notes.md']);
  });

});
