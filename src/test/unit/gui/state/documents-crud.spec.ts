/**
 * documents store — CRUD / path-mutation / snapshot tier. Sibling documents.spec.ts
 * pins the save pipeline (FileOps routing, typing races, autosave, mtime stamp);
 * this file pins the per-doc bookkeeping around it: create/register, rename/move
 * (file + directory), delete/close by path, hydrate's per-doc disk reconcile, and
 * the persist() snapshot write — including the failure tier for each I/O seam
 */
import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { createDocumentsStore } from '$lib/gui/state/documents';

function mockPlatform() {
  return {
    fs: {
      writeTextFile: vi.fn().mockResolvedValue(undefined),
      readTextFile: vi.fn().mockResolvedValue(''),
      stat: vi.fn().mockResolvedValue({ mtime: 1 }),
      exists: vi.fn().mockResolvedValue(true),
    },
    path: { join: vi.fn((...p: string[]) => Promise.resolve(p.join('/'))) },
  };
}
const asPlatform = (p: ReturnType<typeof mockPlatform>) =>
  p as unknown as Parameters<typeof createDocumentsStore>[0];

/** the store's disk seam, wired to the mock: the platform mock stays the disk and can still fail */
function wiredStore(p: ReturnType<typeof mockPlatform>, autoSave?: () => boolean) {
  const docs = createDocumentsStore(asPlatform(p), vi.fn(), autoSave);
  docs.setFileRead(async (uri: string) => ({ content: await p.fs.readTextFile(uri) }));
  docs.setStateWrite(async (files: { path: string; content: string }[]): Promise<void> => {
    for (const file of files) await p.fs.writeTextFile(file.path, file.content);
  });
  return docs;
}

const doc = (over: Record<string, unknown> = {}) => ({
  path: '/vault/note.md', filename: 'note.md', mkdn: 'hi',
  isDirty: false, lastModified: 1, lastSaved: 0, ...over,
}) as MkdnDoc;

const state = (docs: ReturnType<typeof createDocumentsStore>): Record<string, MkdnDoc> =>
  get(docs) as Record<string, MkdnDoc>;

// create / register

describe('documents — create & register', () => {

  it('newDocument creates an Untitled, pathless, clean doc (generated id)', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.newDocument();
    const d: MkdnDoc = state(docs)[id];
    expect(d.filename).toBe('Untitled.md');
    expect(d.path).toBe('');
    expect(d.mkdn).toBe('');
    expect(d.isDirty).toBe(false);
  });

  it('newDocument honors a caller-supplied id', () => {
    const docs = wiredStore(mockPlatform());
    expect(docs.newDocument('fixed-id')).toBe('fixed-id');
    expect(state(docs)['fixed-id']).toBeDefined();
  });

  it('isEmpty reflects whether any doc is open', () => {
    const docs = wiredStore(mockPlatform());
    expect(docs.isEmpty()).toBe(true);
    docs.openMkdn(doc());
    expect(docs.isEmpty()).toBe(false);
  });

  it('genId prefixes the generated uuid', () => {
    const docs = wiredStore(mockPlatform());
    expect(docs.genId('doc-')).toMatch(/^doc-[0-9a-f-]{36}$/);
  });

});

// filename / content updates

describe('documents — updateFname / updateMkdn', () => {

  it('updateFname renames; an empty filename keeps the old one', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc());
    docs.updateFname(id, 'renamed.md');
    expect(state(docs)[id].filename).toBe('renamed.md');
    docs.updateFname(id, '');
    expect(state(docs)[id].filename).toBe('renamed.md'); // '' rejected, old kept
  });

  it('updateMkdn replaces content and dirties the doc', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'old' }));
    docs.updateMkdn(id, 'new');
    const d: MkdnDoc = state(docs)[id];
    expect(d.mkdn).toBe('new');
    expect(d.isDirty).toBe(true);
  });

  it('updateMkdn back to the base text leaves the doc clean (an undo to the saved text)', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'saved' }));
    docs.updateMkdn(id, 'saved + typing');
    expect(state(docs)[id].isDirty).toBe(true);
    docs.updateMkdn(id, 'saved');
    const d: MkdnDoc = state(docs)[id];
    expect(d.mkdn).toBe('saved');
    expect(d.base).toBe('saved');
    expect(d.isDirty).toBe(false);
  });

  it('edge: updateMkdn on a doc with no base dirties it, whatever the text', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.newDocument();
    docs.updateMkdn(id, '');
    expect(state(docs)[id].base).toBeUndefined();
    expect(state(docs)[id].isDirty).toBe(true);
  });

});

// rename / move (file + directory)

describe('documents — rename & move by path', () => {

  it('renameDocument retargets EVERY doc open at the old path', () => {
    const docs = wiredStore(mockPlatform());
    const a: string = docs.openMkdn(doc());
    const b: string = docs.openMkdn(doc()); // same file open twice (split panes)
    const c: string = docs.openMkdn(doc({ path: '/vault/other.md', filename: 'other.md' }));

    docs.renameDocument('/vault/note.md', '/vault/renamed.md');

    expect(state(docs)[a]).toMatchObject({ path: '/vault/renamed.md', filename: 'renamed.md' });
    expect(state(docs)[b]).toMatchObject({ path: '/vault/renamed.md', filename: 'renamed.md' });
    expect(state(docs)[c].path).toBe('/vault/other.md'); // untouched
  });

});

// delete by path

describe('documents — delete by path', () => {

  it('markDeletedByPath flags matching docs, preserving content', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'keep me' }));
    docs.markDeletedByPath('/vault/note.md');
    const d: MkdnDoc = state(docs)[id];
    expect(d.isDeleted).toBe(true);
    expect(d.mkdn).toBe('keep me'); // content survives the disk delete
  });

  it('markDeletedByPath on a folder flags only docs under it', () => {
    const docs = wiredStore(mockPlatform());
    const inside: string = docs.openMkdn(doc({ path: '/vault/dir/a.md' }));
    const outside: string = docs.openMkdn(doc({ path: '/vault/b.md' }));
    docs.markDeletedByPath('/vault/dir');
    expect(state(docs)[inside].isDeleted).toBe(true);
    expect(state(docs)[outside].isDeleted).toBeUndefined();
  });

  it('markDeletedByPath on a folder leaves a sibling that only shares the prefix ("dirx.md")', () => {
    const docs = wiredStore(mockPlatform());
    const sib: string = docs.openMkdn(doc({ path: '/vault/dirx.md' }));
    docs.markDeletedByPath('/vault/dir');
    expect(state(docs)[sib].isDeleted).toBeUndefined();
  });

});

// unsaved edits at a path

describe('documents.unsavedAt — the notes a delete would leave with unsaved edits', () => {

  it('names a note with unsaved edits at the path', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => false);
    docs.openMkdn(doc({ isDirty: true }));
    expect(docs.unsavedAt('/vault/note.md')).toEqual(['/vault/note.md']);
  });

  it('names every note with unsaved edits under a folder, at any depth', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => false);
    docs.openMkdn(doc({ path: '/vault/dir/a.md', isDirty: true }));
    docs.openMkdn(doc({ path: '/vault/dir/deep/b.md', isDirty: true }));
    docs.openMkdn(doc({ path: '/vault/c.md', isDirty: true }));
    expect(docs.unsavedAt('/vault/dir')).toEqual(['/vault/dir/a.md', '/vault/dir/deep/b.md']);
  });

  it('edge: leaves out a sibling that only shares the prefix ("dirx.md")', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => false);
    docs.openMkdn(doc({ path: '/vault/dirx.md', isDirty: true }));
    expect(docs.unsavedAt('/vault/dir')).toEqual([]);
  });

  it('edge: leaves out a note whose edits are saved', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => false);
    docs.openMkdn(doc({ path: '/vault/dir/a.md' }));
    expect(docs.unsavedAt('/vault/dir')).toEqual([]);
  });

  it('edge: names a note open in two tabs once', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => false);
    docs.openMkdn(doc({ isDirty: true }));
    docs.openMkdn(doc({ isDirty: true }));
    expect(docs.unsavedAt('/vault/note.md')).toEqual(['/vault/note.md']);
  });

  it('edge: with Auto save on, names nothing (the edits save within seconds)', () => {
    const docs = wiredStore(mockPlatform(), (): boolean => true);
    docs.openMkdn(doc({ isDirty: true }));
    expect(docs.unsavedAt('/vault/note.md')).toEqual([]);
  });

});

// saveFile guards

describe('documents.saveFile — id/path guards', () => {

  it('resolves as a no-op for an unknown id (no write attempted)', async () => {
    const docs = wiredStore(mockPlatform());
    const fileWrite = vi.fn().mockResolvedValue(undefined);
    docs.setFileWrite(fileWrite);
    await expect(docs.saveFile('missing')).resolves.toBeUndefined();
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('resolves as a no-op for a pathless doc', async () => {
    const docs = wiredStore(mockPlatform());
    const fileWrite = vi.fn().mockResolvedValue(undefined);
    docs.setFileWrite(fileWrite);
    const id: string = docs.openMkdn(doc({ path: undefined }));
    await expect(docs.saveFile(id)).resolves.toBeUndefined();
    expect(fileWrite).not.toHaveBeenCalled();
  });

});

// hydrate — per-doc disk reconcile

describe('documents.hydrate — per-doc disk reconcile', () => {

  const snapshotPlatform = (snapshot: Record<string, MkdnDoc>) => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json')
                                                              ? Promise.resolve(JSON.stringify(snapshot))
                                                              : Promise.resolve('disk content')
                                                          );
    return platform;
  };

  it('a snapshot doc whose file vanished loads as-is (per-doc read failure tolerated)', async () => {
    const snapshot: Record<string, MkdnDoc> = { a: doc({ mkdn: 'from snapshot' }) };
    const platform = snapshotPlatform(snapshot);
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json')
                                                              ? Promise.resolve(JSON.stringify(snapshot))
                                                              : Promise.reject(new Error('ENOENT'))
                                                          ); // the doc's file is gone
    platform.fs.exists = vi.fn().mockResolvedValue(false);
    const docs = wiredStore(platform);

    await expect(docs.hydrate('/vault/.tendr')).resolves.toBeUndefined();

    // kept from the snapshot, not dropped — its delete is handled elsewhere
    expect(state(docs)['a'].mkdn).toBe('from snapshot');
  });

  it('failure: an unwired read rejects before the snapshot can reset the store', async () => {
    const docs = createDocumentsStore(asPlatform(mockPlatform()), vi.fn());
    docs.openMkdn(doc());

    await expect(docs.hydrate('/vault/.tendr')).rejects.toThrow(/setFileRead/);
    expect(Object.keys(state(docs))).toHaveLength(1);
  });

  it('a pathless snapshot doc is loaded without any disk read', async () => {
    const snapshot: Record<string, MkdnDoc> = { a: doc({ path: '', mkdn: 'draft' }) };
    const platform = snapshotPlatform(snapshot);
    const docs = wiredStore(platform);

    await docs.hydrate('/vault/.tendr');

    expect(state(docs)['a'].mkdn).toBe('draft');
    // only documents.json itself was read
    expect(platform.fs.readTextFile).toHaveBeenCalledTimes(1);
  });

  it('a dirty snapshot doc keeps its unsaved buffer and base, and its file is not read', async () => {
    const snapshot: Record<string, MkdnDoc> = {
      a: doc({ mkdn: 'UNSAVED', base: 'saved', isDirty: true }),
    };
    const platform = snapshotPlatform(snapshot);
    const docs = wiredStore(platform);

    await docs.hydrate('/vault/.tendr');

    expect(state(docs)['a'].mkdn).toBe('UNSAVED');
    expect(state(docs)['a'].base).toBe('saved');
    expect(state(docs)['a'].isDirty).toBe(true);
    expect(platform.fs.readTextFile).toHaveBeenCalledTimes(1);
  });

  it('a snapshot doc matching disk is NOT re-stamped (no stat, content kept)', async () => {
    const snapshot: Record<string, MkdnDoc> = { a: doc({ mkdn: 'disk content' }) };
    const platform = snapshotPlatform(snapshot);
    const docs = wiredStore(platform);

    await docs.hydrate('/vault/.tendr');

    expect(state(docs)['a'].mkdn).toBe('disk content');
    expect(platform.fs.stat).not.toHaveBeenCalled();
  });

  it('a dirty snapshot doc holding its base text loads clean, with no save scheduled', async () => {
    vi.useFakeTimers();
    try {
      const snapshot: Record<string, MkdnDoc> = {
        a: doc({ mkdn: 'disk content', base: 'disk content', isDirty: true }),
      };
      const platform = snapshotPlatform(snapshot);
      const docs = wiredStore(platform);
      const write = vi.fn().mockImplementation((_p: string, c: string): Promise<string> => Promise.resolve(c));
      docs.setFileWrite(write);

      await docs.hydrate('/vault/.tendr');

      expect(state(docs)['a'].isDirty).toBe(false);
      expect(state(docs)['a'].mkdn).toBe('disk content');
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(5000);
      expect(write).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('a dirty snapshot doc holding its base text follows the disk, as a clean doc does', async () => {
    const snapshot: Record<string, MkdnDoc> = {
      a: doc({ mkdn: 'old disk', base: 'old disk', isDirty: true }),
    };
    const platform = snapshotPlatform(snapshot);
    const docs = wiredStore(platform);

    await docs.hydrate('/vault/.tendr');

    expect(state(docs)['a'].mkdn).toBe('disk content');
    expect(state(docs)['a'].base).toBe('disk content');
    expect(state(docs)['a'].isDirty).toBe(false);
  });

});

// persist — session snapshot write

describe('documents.persist — session snapshot write', () => {

  it('FAILURE: persist() rejects, naming the missing binding, when the state write is unbound', async () => {
    const platform = mockPlatform();
    const docs = createDocumentsStore(asPlatform(platform), vi.fn());
    await expect(docs.persist('/vault/.tendr')).rejects.toThrow('state write not wired');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('writes the full store as pretty JSON to <configPath>/documents.json', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc());

    await docs.persist('/vault/.tendr');

    expect(platform.fs.writeTextFile).toHaveBeenCalledTimes(1);
    const [path, content] = platform.fs.writeTextFile.mock.calls[0] as [string, string];
    expect(path).toBe('/vault/.tendr/documents.json');
    expect(JSON.parse(content)[id].path).toBe('/vault/note.md');
  });

  // persist() snapshots the store synchronously then awaits the write OUTSIDE the
  // update() callback, so both a sync throw (a cyclic state breaking JSON.stringify)
  // and an async write rejection reach the caller as a rejected promise. The save
  // orchestrator routes that failure to its onError surface.
  it('persist() rejects to the caller when the write throws synchronously', async () => {
    const platform = mockPlatform();
    platform.fs.writeTextFile = vi.fn().mockImplementation(() => {
      throw new Error('disk full'); // sync throw
    });
    const docs = wiredStore(platform);
    docs.openMkdn(doc());

    await expect(docs.persist('/vault/.tendr')).rejects.toThrow('disk full');
  });

  it('persist() rejects to the caller when the write rejects asynchronously', async () => {
    const platform = mockPlatform();
    platform.fs.writeTextFile = vi.fn().mockRejectedValue(new Error('disk full async'));
    const docs = wiredStore(platform);
    docs.openMkdn(doc());

    await expect(docs.persist('/vault/.tendr')).rejects.toThrow('disk full async');
  });

});

// reload from disk: hydrate and syncExternal report a read that fails for a file still there

describe('documents — reload from disk failure tier', () => {

  function reloadStore(read: (path: string) => Promise<string>, exists: boolean | Error = true) {
    const platform = mockPlatform();
    const snapshot: Record<string, MkdnDoc> = { a: doc({ mkdn: 'from snapshot' }) };
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json') ? Promise.resolve(JSON.stringify(snapshot)) : read(p)
                                                          );
    platform.fs.exists = exists instanceof Error ? vi.fn().mockRejectedValue(exists) : vi.fn().mockResolvedValue(exists);
    const fail = vi.fn();
    const docs = createDocumentsStore(asPlatform(platform), fail);
    docs.setFileRead(async (uri: string) => ({ content: await platform.fs.readTextFile(uri) }));
    return { docs, fail, platform };
  }

  it('hydrate: a changed file reloads into its buffer', async () => {
    const { docs, fail } = reloadStore(async () => 'on disk');
    await docs.hydrate('/vault/.tendr');
    expect(state(docs)['a'].mkdn).toBe('on disk');
    expect(fail).not.toHaveBeenCalled();
  });

  it('FAILURE: hydrate: an unreadable file that is still there toasts with the original error', async () => {
    const { docs, fail } = reloadStore(() => Promise.reject(new Error('EACCES: permission denied')));
    await docs.hydrate('/vault/.tendr');
    expect(state(docs)['a'].mkdn).toBe('from snapshot');
    expect(fail).toHaveBeenCalledWith('Could not reload note.md', expect.objectContaining({ message: 'EACCES: permission denied' }));
  });

  it('FAILURE: hydrate: a failed existence check still reports the read error', async () => {
    const { docs, fail } = reloadStore(() => Promise.reject(new Error('EACCES: permission denied')), new Error('stat refused'));
    await docs.hydrate('/vault/.tendr');
    expect(state(docs)['a'].mkdn).toBe('from snapshot');
    expect(fail).toHaveBeenCalledWith('Could not reload note.md', expect.objectContaining({ message: 'EACCES: permission denied' }));
  });

  it('EDGE: hydrate: a media doc is never read as text', async () => {
    const platform = mockPlatform();
    const snapshot: Record<string, MkdnDoc> = { a: doc({ path: '/vault/pic.png', filename: 'pic.png', mkdn: '' }) };
    platform.fs.readTextFile = vi.fn().mockResolvedValue(JSON.stringify(snapshot));
    const docs = createDocumentsStore(asPlatform(platform), vi.fn());
    docs.setFileRead(async (uri: string) => ({ content: await platform.fs.readTextFile(uri) }));
    await docs.hydrate('/vault/.tendr');
    expect(platform.fs.readTextFile).toHaveBeenCalledTimes(1);
  });

  it('syncExternal: a changed file reloads, and a vanished one is left as-is without a toast', async () => {
    const { docs, fail, platform } = reloadStore(async () => 'x');
    docs.openMkdn(doc({ path: '/vault/gone.md', filename: 'gone.md', mkdn: 'kept' }));
    docs.openMkdn(doc({ path: '/vault/edited.md', filename: 'edited.md', mkdn: 'old' }));
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p === '/vault/edited.md' ? Promise.resolve('new') : Promise.reject(new Error('ENOENT'))
                                                          );
    platform.fs.exists = vi.fn().mockImplementation((p: string) => Promise.resolve(p !== '/vault/gone.md'));
    expect(await docs.syncExternal()).toBe(1);
    const byPath = (p: string): MkdnDoc => Object.values(state(docs)).find((d: MkdnDoc) => d.path === p)!;
    expect(byPath('/vault/edited.md').mkdn).toBe('new');
    expect(byPath('/vault/gone.md').mkdn).toBe('kept');
    expect(fail).not.toHaveBeenCalled();
  });

  it('FAILURE: syncExternal: an unreadable file toasts, and the other docs still sync', async () => {
    const { docs, fail, platform } = reloadStore(async () => 'x');
    docs.openMkdn(doc({ path: '/vault/locked.md', filename: 'locked.md', mkdn: 'kept' }));
    docs.openMkdn(doc({ path: '/vault/edited.md', filename: 'edited.md', mkdn: 'old' }));
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
      p === '/vault/edited.md' ? Promise.resolve('new') : Promise.reject(new Error('EACCES: permission denied')));
    expect(await docs.syncExternal()).toBe(1);
    expect(fail).toHaveBeenCalledWith('Could not reload locked.md', expect.objectContaining({ message: 'EACCES: permission denied' }));
  });

});
