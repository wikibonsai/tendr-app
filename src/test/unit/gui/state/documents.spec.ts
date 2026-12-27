import { describe, it, expect, vi, type Mock } from 'vitest';
import { get } from 'svelte/store';
import * as synthesis from '@wikibonsai/synth-core';
import { createDocumentsStore } from '$lib/gui/state/documents';
import { logged } from '../../fixtures/logged';

/**
 * wire the REAL synth's FileOps into the docs store and answer the fs-level write mock,
 * where specs assert written content. The save-time `: mtime ::` stamp lives INSIDE
 * FileOps.write (auto-stamp, one write), and compose wires the stamp + template gate from
 * the config core, so these tests exercise the actual gate + stamp + returned-content
 * contract, not a reimplementation. Paths under /vault/template/t.* are templates. The
 * vault is loaded and scanned (empty): FileOps only writes inside a scanned vault
 */
async function wireFileOps(
  docs: ReturnType<typeof createDocumentsStore>,
): Promise<ReturnType<typeof vi.fn>> {
  const fsWrite = vi.fn().mockResolvedValue(undefined);
  // ONE environment: io.fs carries the read surface AND the write half under test
  const synth: synthesis.Synth = synthesis.compose({
    io: {
      fs: {
        exists: async (): Promise<boolean> => false,
        readTextFile: async (): Promise<string> => '',
        writeTextFile: fsWrite,
        renameFile: vi.fn().mockResolvedValue(undefined),
        removeFile: vi.fn().mockResolvedValue(undefined),
        stat: vi.fn().mockResolvedValue({ mtime: 1 }),
        readDir: vi.fn().mockResolvedValue([]),
        createDir: vi.fn().mockResolvedValue(undefined),
        writeBinaryFile: vi.fn().mockResolvedValue(undefined),
        removeDir: vi.fn().mockResolvedValue(undefined),
        scan: vi.fn().mockResolvedValue({ mtimes: {}, texts: {} }),
      },
      path: { join: async (...p: string[]): Promise<string> => p.filter(Boolean).join('/') },
    },
    parse: { parseFiles: async (): Promise<synthesis.myco.mkdn.ParseAllResult> => ({ data: {}, errors: [] }) },
  } as unknown as synthesis.CoreEnv, { getVaultPath: (): string => '/vault' });
  await synth.load();
  await synth.build();
  docs.setFileWrite(synth.file.update);
  return fsWrite;
}

/**
 * a plain fileWrite stub honoring the write contract: write() resolves with the content
 * actually written (here an echo, i.e. nothing stamped)
 */
const echoWrite = () =>
  vi.fn().mockImplementation((_p: string, c: string): Promise<string> => Promise.resolve(c));

function mockPlatform() {
  return {
    fs: {
      writeTextFile: vi.fn().mockResolvedValue(undefined),
      readTextFile: vi.fn().mockResolvedValue(''),
      stat: vi.fn().mockResolvedValue({ mtime: 1 }),
    },
    path: { join: vi.fn((...p: string[]) => Promise.resolve(p.join('/'))) },
  };
}
const asPlatform = (p: ReturnType<typeof mockPlatform>) =>
  p as unknown as Parameters<typeof createDocumentsStore>[0];

/**
 * the store's disk seam, wired to the mock: the platform mock stays the disk and can still fail.
 * `fail` is the toast seam: a failed save tells the user through it
 */
function wiredStore(p: ReturnType<typeof mockPlatform>, fail: (title: string, error: unknown) => void = vi.fn()) {
  const docs = createDocumentsStore(asPlatform(p), fail);
  docs.setFileRead(async (uri: string) => ({ content: await p.fs.readTextFile(uri) }));
  return docs;
}

const doc = (over: Record<string, unknown> = {}) => ({
  path: '/vault/note.md', filename: 'note.md', mkdn: 'hi',
  isDirty: true, lastModified: 1, lastSaved: 0, ...over,
}) as MkdnDoc;

describe('documents.saveFile — routes the write through FileOps', () => {

  // regression (same class as the zombie-nav bug): saveFile wrote doc.mkdn to disk
  // DIRECTLY (platform.fs.writeTextFile), unmarked — so the file watcher saw the app's
  // own save as an EXTERNAL change (risking a false "changed externally" conflict).
  // Fix: route through the injected FileOps.write via setFileWrite.
  it('uses the injected fileWrite, not a raw platform write', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const fileWrite = echoWrite();
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc());
    await docs.saveFile(id);

    expect(fileWrite).toHaveBeenCalledWith('/vault/note.md', 'hi', undefined);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    // marks the doc clean after a successful save
    expect((get(docs) as Record<string, MkdnDoc>)[id].isDirty).toBe(false);
  });

  it('throws when FileOps is not wired (no raw-write escape hatch)', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);

    const id: string = docs.openMkdn(doc());
    await expect(docs.saveFile(id)).rejects.toThrow(/FileOps not wired/);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('a FAILED write leaves the doc dirty (the next autosave retries — no false "saved")', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const fileWrite = vi.fn().mockRejectedValueOnce(new Error('disk full'));
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc());
    await expect(docs.saveFile(id)).resolves.not.toThrow();

    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.isDirty).toBe(true);        // NOT marked clean — the write never landed
    expect(after.lastSaved).toBe(0);         // no phantom save timestamp
    // logged as an error naming the user's file, not the documents store
    expect(logged('error')).toContainEqual(expect.objectContaining({ tag: '[documents]', args: ['failed to save /vault/note.md:', expect.any(Error)] }));
  });

});

describe('documents.saveFile — a failed save tells the user', () => {

  // one toast per failure episode: autosave retries a failing doc, and a toast per retry
  // would bury the user. A clean write ends the episode, so the next failure toasts again.
  type Fail = Mock<(title: string, error: unknown) => void>;
  type FileWrite = (path: string, content: string, opts?: { base?: string }) => Promise<string>;
  function failingStore(fileWrite: FileWrite): { docs: ReturnType<typeof createDocumentsStore>; fail: Fail; id: string } {
    const fail: Fail = vi.fn<(title: string, error: unknown) => void>();
    const docs = wiredStore(mockPlatform(), fail);
    docs.setFileWrite(fileWrite);
    const id: string = docs.openMkdn(doc());
    return { docs, fail, id };
  }

  it('success: a clean write tells the user nothing', async () => {
    const { docs, fail, id } = failingStore(echoWrite());
    await docs.saveFile(id);
    expect(fail).not.toHaveBeenCalled();
  });

  it('failure: a failed write toasts, naming the file, with the original error', async () => {
    const error: Error = new Error('Permission denied (os error 13)');
    const { docs, fail, id } = failingStore(vi.fn().mockRejectedValue(error));
    await docs.saveFile(id);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledWith('Could not save "note.md"', error);
  });

  it('edge: retries that keep failing toast once', async () => {
    const { docs, fail, id } = failingStore(vi.fn().mockRejectedValue(new Error('disk full')));
    await docs.saveFile(id);
    await docs.saveFile(id);
    await docs.saveFile(id);
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('edge: a failure after a clean write toasts again', async () => {
    const fileWrite = vi.fn()
                        .mockRejectedValueOnce(new Error('first'))
                        .mockImplementationOnce((_p: string, c: string): Promise<string> => Promise.resolve(c))
                        .mockRejectedValueOnce(new Error('second'));
    const { docs, fail, id } = failingStore(fileWrite);
    await docs.saveFile(id);
    await docs.saveFile(id);
    docs.updateMkdn(id, 'hi again');
    await docs.saveFile(id);
    expect(fail).toHaveBeenCalledTimes(2);
    expect(fail).toHaveBeenLastCalledWith('Could not save "note.md"', expect.objectContaining({ message: 'second' }));
  });

  it('edge: each failing doc gets its own toast', async () => {
    const { docs, fail, id } = failingStore(vi.fn().mockRejectedValue(new Error('disk full')));
    const other: string = docs.openMkdn(doc({ path: '/vault/other.md', filename: 'other.md' }));
    await docs.saveFile(id);
    await docs.saveFile(other);
    expect(fail).toHaveBeenCalledTimes(2);
    expect(fail).toHaveBeenCalledWith('Could not save "other.md"', expect.any(Error));
  });

  it('a save that landed but could not finish toasts, stays dirty, and bases the next save on what landed', async () => {
    const fileWrite = vi.fn()
                        .mockRejectedValueOnce(new synthesis.OutOfSyncError('/vault/note.md', 'on disk', new Error('index broke')))
                        .mockImplementationOnce((_p: string, c: string): Promise<string> => Promise.resolve(c));
    const { docs, fail, id } = failingStore(fileWrite);
    docs.updateMkdn(id, 'edited');
    await docs.saveFile(id);
    expect(fail).toHaveBeenCalledWith('Could not save "note.md"', expect.objectContaining({ message: 'index broke' }));
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toMatchObject({ mkdn: 'edited', base: 'on disk', isDirty: true });
    await docs.saveFile(id);
    expect(fileWrite).toHaveBeenLastCalledWith('/vault/note.md', 'edited', { base: 'on disk' });
    expect((get(docs) as Record<string, MkdnDoc>)[id].isDirty).toBe(false);
  });

  it('edge: a save that never landed keeps its base', async () => {
    const { docs, id } = failingStore(vi.fn().mockRejectedValue(new Error('disk full')));
    const base: string | undefined = (get(docs) as Record<string, MkdnDoc>)[id].base;
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id].base).toBe(base);
  });

  it('edge: a doc closed while its save was landing stays closed', async () => {
    let close: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (): Promise<string> => {
      close();
      throw new synthesis.OutOfSyncError('/vault/note.md', 'on disk', new Error('index broke'));
    });
    const { docs, id } = failingStore(fileWrite);
    // the tab closes answered Don't save: its edits drop, then its doc is released
    close = (): void => { docs.discard(id); docs.pruneExcept(new Set()); };
    await docs.saveFile(id);
    expect(get(docs)).not.toHaveProperty(id);
  });

  it('edge: a doc replaced while its save was landing keeps its own base', async () => {
    let replace: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (): Promise<string> => {
      replace();
      throw new synthesis.OutOfSyncError('/vault/note.md', 'on disk', new Error('index broke'));
    });
    const { docs, id } = failingStore(fileWrite);
    replace = (): void => docs.replaceDocument(id, doc({ path: '/vault/b.md', filename: 'b.md', mkdn: 'B', isDirty: false }));
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toMatchObject({ path: '/vault/b.md', base: 'B' });
  });

  it('edge: a doc replaced while its save was succeeding keeps its own text, base and unsaved edits', async () => {
    let replace: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (_p: string, c: string): Promise<string> => {
      replace();
      return c;
    });
    const { docs, id } = failingStore(fileWrite);
    const next: MkdnDoc = doc({ path: '/vault/b.md', filename: 'b.md', mkdn: 'B', base: 'B on disk', isDirty: true });
    replace = (): void => docs.replaceDocument(id, next);
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toEqual(next);
  });

  it('edge: a replaced doc holding the same text as the saved one is not marked saved', async () => {
    let replace: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (_p: string, c: string): Promise<string> => {
      replace();
      return c;
    });
    const { docs, id } = failingStore(fileWrite);
    const next: MkdnDoc = doc({ path: '/vault/b.md', filename: 'b.md', base: 'B on disk', isDirty: true });
    replace = (): void => docs.replaceDocument(id, next);
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toEqual(next);
  });

  it('edge: a doc renamed while its save was succeeding is still the saved one', async () => {
    let rename: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (_p: string, c: string): Promise<string> => {
      rename();
      return c;
    });
    const { docs, id } = failingStore(fileWrite);
    docs.updateMkdn(id, 'edited');
    rename = (): void => docs.renameDocument('/vault/note.md', '/vault/new.md');
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id])
      .toMatchObject({ path: '/vault/new.md', base: 'edited', isDirty: false });
  });

  it('edge: a doc renamed while its save was landing bases the next save on what landed', async () => {
    let rename: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (): Promise<string> => {
      rename();
      throw new synthesis.OutOfSyncError('/vault/note.md', 'on disk', new Error('index broke'));
    });
    const { docs, id } = failingStore(fileWrite);
    rename = (): void => docs.renameDocument('/vault/note.md', '/vault/new.md');
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toMatchObject({ path: '/vault/new.md', base: 'on disk' });
  });

  it('edge: an append to the same doc while its save was succeeding keeps the append, on the saved base', async () => {
    let append: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (_p: string, c: string): Promise<string> => {
      append();
      return c;
    });
    const { docs, id } = failingStore(fileWrite);
    docs.updateMkdn(id, 'edited');
    append = (): void => docs.replaceDocument(id, {
      ...(get(docs) as Record<string, MkdnDoc>)[id], mkdn: 'edited + more', isDirty: true,
    });
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id])
      .toMatchObject({ mkdn: 'edited + more', base: 'edited', isDirty: true });
  });

  it('edge: a doc replaced while its save was refused is not marked conflicted', async () => {
    let replace: () => void = (): void => {};
    const fileWrite = vi.fn().mockImplementation(async (): Promise<string> => {
      replace();
      throw new synthesis.FileChangedError('/vault/note.md');
    });
    const { docs, id } = failingStore(fileWrite);
    const next: MkdnDoc = doc({ path: '/vault/b.md', filename: 'b.md', mkdn: 'B', base: 'B' });
    replace = (): void => docs.replaceDocument(id, next);
    await docs.saveFile(id);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toEqual(next);
  });

  it('edge: a disk conflict marks the doc conflicted and leaves the toast to the conflict banner', async () => {
    const { docs, fail, id } = failingStore(vi.fn().mockRejectedValue(new synthesis.FileChangedError('/vault/note.md')));
    await docs.saveFile(id);
    expect(fail).not.toHaveBeenCalled();
    expect((get(docs) as Record<string, MkdnDoc>)[id].isConflicted).toBe(true);
  });

});

// syncFromDisk (path-guarded)

describe('documents.syncFromDisk — path guard against nav races', () => {

  // regression: a knowtree write reads+writes an index file async, then syncs the open
  // doc from disk. If the user navigates that tab to a DIFFERENT file during the async
  // gap, the late sync stamped the old file's content onto the new doc (content of A
  // under path of B) — corrupting it on the next save (tab shows B, content is A).
  // Guard: only sync when the doc at that id is STILL the file the content came from.
  it('is a no-op when the doc was navigated to a different file', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ path: '/vault/a.md', filename: 'a.md', mkdn: 'A' }));
    // the tab gets navigated to b.md in place (in-tab nav / wikilink-follow-replace)
    docs.replaceDocument(id, doc({ path: '/vault/b.md', filename: 'b.md', mkdn: 'B', isDirty: false }));
    // a late sync for a.md lands on the same id — must NOT clobber b's content
    docs.syncFromDisk(id, 'A-late', 2, '/vault/a.md');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.path).toBe('/vault/b.md');
    expect(after.mkdn).toBe('B'); // unchanged — the stale a.md sync was rejected
  });

  it('applies when the doc is still the same file', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ path: '/vault/a.md', filename: 'a.md', mkdn: 'A', isDirty: false }));
    docs.syncFromDisk(id, 'A-updated', 5, '/vault/a.md');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('A-updated');
    expect(after.isDirty).toBe(false);
  });

  it('still applies without an expectedPath (back-compat)', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ path: '/vault/a.md', mkdn: 'A' }));
    docs.syncFromDisk(id, 'A-updated', 5);
    expect((get(docs) as Record<string, MkdnDoc>)[id].mkdn).toBe('A-updated');
  });

});

// copySaved (the buffer's text landed in a copy)

describe('documents.copySaved — a copy of the buffer\'s text landed', () => {

  it('the doc is based on the copied text and clean while the buffer holds it', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.updateMkdn(id, 'A edited');
    docs.copySaved(id, 'A edited');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.base).toBe('A edited');
    expect(after.isDirty).toBe(false);
    expect(after.mkdn).toBe('A edited');
  });

  it('typing after the copy makes the doc dirty again', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.updateMkdn(id, 'A edited');
    docs.copySaved(id, 'A edited');
    docs.updateMkdn(id, 'A edited more');
    expect((get(docs) as Record<string, MkdnDoc>)[id].isDirty).toBe(true);
  });

  it('edge: text typed while the picker was open stays unsaved: the doc is dirty on the copied base', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.updateMkdn(id, 'A edited');
    docs.updateMkdn(id, 'A edited more');
    docs.copySaved(id, 'A edited');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.base).toBe('A edited');
    expect(after.mkdn).toBe('A edited more');
    expect(after.isDirty).toBe(true);
  });

  it('edge: an unknown id changes nothing', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    const before: Record<string, MkdnDoc> = get(docs) as Record<string, MkdnDoc>;
    docs.copySaved('nope', 'x');
    expect(get(docs)).toStrictEqual(before);
    expect((get(docs) as Record<string, MkdnDoc>)[id].base).toBe('A');
  });

  it('a copy that landed as a vault note is the doc\'s file now: its path and name, not deleted, clean, unmarked', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.updateMkdn(id, 'A edited');
    docs.copySaved(id, 'A edited', '/vault/notes/copy.md');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.path).toBe('/vault/notes/copy.md');
    expect(after.filename).toBe('copy.md');
    expect(after.isDeleted).toBe(false);
    expect(after.base).toBe('A edited');
    expect(after.mkdn).toBe('A edited');
    expect(after.isDirty).toBe(false);
    expect(after.isCopied).toBeUndefined();
  });

  it('edge: text typed while the picker was open stays unsaved on the landed copy: dirty at its new path', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.updateMkdn(id, 'A edited');
    docs.updateMkdn(id, 'A edited more');
    docs.copySaved(id, 'A edited', '/vault/copy.md');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.path).toBe('/vault/copy.md');
    expect(after.isDeleted).toBe(false);
    expect(after.base).toBe('A edited');
    expect(after.mkdn).toBe('A edited more');
    expect(after.isDirty).toBe(true);
    expect(after.isCopied).toBeUndefined();
  });

  it('a copy with no landing leaves the doc at the gone file, flagged deleted and marked copied', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.copySaved(id, 'A');
    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.path).toBe('/vault/note.md');
    expect(after.isDeleted).toBe(true);
    expect(after.isCopied).toBe(true);
  });

});

// isCopied (the buffer's text is saved in a copy)

describe('documents.isCopied — the doc knows its text is saved in a copy', () => {

  it('copySaved marks the doc copied while the buffer holds the copied text', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.updateMkdn(id, 'A edited');
    docs.copySaved(id, 'A edited');
    expect((get(docs) as Record<string, MkdnDoc>)[id].isCopied).toBe(true);
  });

  // the mark is present only while set: an edited doc carries no isCopied key, so the
  // session snapshot does not fill with `isCopied: false`
  it('an edit leaves no isCopied key on the doc', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.updateMkdn(id, 'A edited');
    expect((get(docs) as Record<string, MkdnDoc>)[id]).not.toHaveProperty('isCopied');
  });

  it('the persisted snapshot carries no isCopied key for an edited doc', async () => {
    const docs = wiredStore(mockPlatform());
    const stateWrite = vi.fn().mockResolvedValue(undefined);
    docs.setStateWrite(stateWrite);
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.updateMkdn(id, 'A edited');
    await docs.persist('/vault/.tendr');
    const snapshot: Record<string, MkdnDoc> = JSON.parse(stateWrite.mock.calls[0][0][0].content);
    expect(snapshot[id]).not.toHaveProperty('isCopied');
  });

  it('edge: text typed while the picker was open is not in the copy: the doc is not marked copied', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.updateMkdn(id, 'A edited');
    docs.updateMkdn(id, 'A edited more');
    docs.copySaved(id, 'A edited');
    expect((get(docs) as Record<string, MkdnDoc>)[id]).not.toHaveProperty('isCopied');
  });

  it('typing after the copy clears the mark', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.copySaved(id, 'A');
    docs.updateMkdn(id, 'A more');
    expect((get(docs) as Record<string, MkdnDoc>)[id]).not.toHaveProperty('isCopied');
  });

  it('a reload from disk clears the mark', () => {
    const docs = wiredStore(mockPlatform());
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.copySaved(id, 'A');
    docs.syncFromDisk(id, 'A from disk', 5);
    expect((get(docs) as Record<string, MkdnDoc>)[id]).not.toHaveProperty('isCopied');
  });

  it('following a file landed in place of the deleted one clears the mark', async () => {
    const platform = mockPlatform();
    (platform.fs as Record<string, unknown>).exists = vi.fn().mockResolvedValue(true);
    platform.fs.readTextFile = vi.fn().mockResolvedValue('landed');
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'A', isDirty: false }));
    docs.markDeletedByPath('/vault/note.md');
    docs.copySaved(id, 'A');
    await docs.followReplaced('/vault/note.md', '/vault/landed.md');
    expect((get(docs) as Record<string, MkdnDoc>)[id]).toMatchObject({
      path: '/vault/landed.md', mkdn: 'landed', isDeleted: false,
    });
    expect((get(docs) as Record<string, MkdnDoc>)[id]).not.toHaveProperty('isCopied');
  });

  it('a restored doc keeps the mark while its text is the copied text', async () => {
    const platform = mockPlatform();
    (platform.fs as Record<string, unknown>).exists = vi.fn().mockResolvedValue(false);
    const snapshot = { d1: doc({ mkdn: 'A', base: 'A', isDirty: false, isDeleted: true, isCopied: true }) };
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json')
                                                              ? Promise.resolve(JSON.stringify(snapshot))
                                                              : Promise.reject(new Error('ENOENT'))
                                                          );
    const docs = wiredStore(platform);
    await docs.hydrate('/vault/.tendr');
    expect((get(docs) as Record<string, MkdnDoc>)['d1']).toMatchObject({ mkdn: 'A', isDeleted: true, isCopied: true });
  });

  it('a restored doc whose text moved on from the copy loses the mark', async () => {
    const platform = mockPlatform();
    (platform.fs as Record<string, unknown>).exists = vi.fn().mockResolvedValue(false);
    const snapshot = { d1: doc({ mkdn: 'A more', base: 'A', isDirty: true, isDeleted: true, isCopied: true }) };
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json')
                                                              ? Promise.resolve(JSON.stringify(snapshot))
                                                              : Promise.reject(new Error('ENOENT'))
                                                          );
    const docs = createDocumentsStore(asPlatform(platform), vi.fn(), (): boolean => false);
    docs.setFileRead(async (uri: string) => ({ content: await platform.fs.readTextFile(uri) }));
    await docs.hydrate('/vault/.tendr');
    expect((get(docs) as Record<string, MkdnDoc>)['d1']).toMatchObject({ mkdn: 'A more', isDirty: true });
    expect((get(docs) as Record<string, MkdnDoc>)['d1']).not.toHaveProperty('isCopied');
  });

});

// save (guarded user-save)

describe('documents.save — guarded user-save (Cmd+S / unsaved indicator)', () => {

  // folded in from the former gui/save.ts saveDocById(): save an OPEN doc only if
  // it has unsaved changes; delegate the real write to saveFile (→ FileOps).
  const wired = () => {
    const docs = wiredStore(mockPlatform());
    const fileWrite = echoWrite();
    docs.setFileWrite(fileWrite);
    return { docs, fileWrite };
  };

  it('saves a dirty doc (delegates to saveFile → FileOps)', async () => {
    const { docs, fileWrite } = wired();
    await docs.save(docs.openMkdn(doc({ isDirty: true })));
    expect(fileWrite).toHaveBeenCalledWith('/vault/note.md', 'hi', undefined);
  });

  it('no-ops when the doc is already clean', async () => {
    const { docs, fileWrite } = wired();
    await docs.save(docs.openMkdn(doc({ isDirty: false })));
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('no-ops for a deleted doc', async () => {
    const { docs, fileWrite } = wired();
    await docs.save(docs.openMkdn(doc({ isDirty: true, isDeleted: true })));
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('no-ops for a null / unknown id', async () => {
    const { docs, fileWrite } = wired();
    await docs.save(null);
    await docs.save('missing');
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('no-ops for a doc with no path (never persisted)', async () => {
    const { docs, fileWrite } = wired();
    await docs.save(docs.openMkdn(doc({ isDirty: true, path: undefined })));
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('failure: a save that cannot start tells the user, naming the file, and resolves', async () => {
    const fail: Mock<(title: string, error: unknown) => void> = vi.fn<(title: string, error: unknown) => void>();
    const docs = wiredStore(mockPlatform(), fail);
    const id: string = docs.openMkdn(doc());
    await expect(docs.save(id)).resolves.toBeUndefined();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(fail.mock.calls[0][0]).toBe('Could not save "note.md"');
    expect(fail.mock.calls[0][1]).toEqual(new Error('documents.saveFile: FileOps not wired (call setFileWrite)'));
  });

  it('failure: a failed write tells the user once, not again from save', async () => {
    const fail: Mock<(title: string, error: unknown) => void> = vi.fn<(title: string, error: unknown) => void>();
    const docs = wiredStore(mockPlatform(), fail);
    docs.setFileWrite(vi.fn().mockRejectedValue(new Error('disk full')));
    await docs.save(docs.openMkdn(doc()));
    expect(fail).toHaveBeenCalledTimes(1);
  });

});

// saveFile (typing race)

describe('documents.saveFile — never clobbers edits made while the write is in flight', () => {

  // THE live-editor corruption bug (2026-08-29): saveFile captured doc.mkdn, awaited
  // the write (which runs the WHOLE index-file pipeline synchronously — slow for
  // index files), then unconditionally wrote the captured snapshot back into the
  // store. Keystrokes typed during the await were rolled back; the stale content
  // flowed into the editor as a replace that DELETED the just-typed chars,
  // re-dirtied the doc, re-saved, ping-ponged — doubled chars, vanishing chars,
  // busted undo. The completion update must keep NEWER content + the dirty flag.
  it('keeps content typed during a slow write (stays dirty for the next save)', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    let releaseWrite: () => void = () => {};
    const fileWrite = vi.fn().mockImplementation((_p: string, c: string) =>
                                                   new Promise<string>((resolve) => { releaseWrite = () => resolve(c); })
                                                 );
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc({ mkdn: 'hello' }));
    const saving: Promise<string | undefined> = docs.saveFile(id);

    // user types while the write is in flight
    docs.updateMkdn(id, 'hello world');
    releaseWrite();
    await saving;

    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('hello world');  // NOT rolled back to 'hello'
    expect(after.isDirty).toBe(true);        // newer content still needs saving
  });

  it('a quiet save (no typing during the write) installs the written content and cleans', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const fileWrite = echoWrite();
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc({ mkdn: 'hello' }));
    await docs.saveFile(id);

    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('hello');
    expect(after.isDirty).toBe(false);
  });

});

// load (dirty guard)

describe('documents.load — preserves dirty live docs over the snapshot', () => {

  // load() re-runs on EVERY mount of the main route — including returning from zen
  // mode, where the multiplex page (and its save hotkey) was unmounted. Replacing
  // the store wholesale from the persisted snapshot + disk re-read discarded any
  // unsaved edits made while away (the zen-mode "half the file disappeared" bug).
  it('keeps in-memory dirty edits when the snapshot and disk are stale', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'live zen edits', isDirty: true }));

    const snapshot = {
      [id]: doc({ mkdn: 'stale snapshot', isDirty: false }),
      other: doc({ path: '/vault/other.md', filename: 'other.md', mkdn: 'o', isDirty: false }),
    };
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                            p.endsWith('documents.json')
                                                              ? Promise.resolve(JSON.stringify(snapshot))
                                                              : Promise.resolve('disk content')
                                                          );

    await docs.hydrate('/vault/.tendr');

    const state = get(docs) as Record<string, MkdnDoc>;
    // dirty live doc survives BOTH the snapshot replace and the disk re-read
    expect(state[id].mkdn).toBe('live zen edits');
    expect(state[id].isDirty).toBe(true);
    // clean docs still load from the snapshot + sync from disk
    expect(state['other']).toBeDefined();
    expect(state['other'].mkdn).toBe('disk content');
  });

});

// load (restored edits)

describe('documents.hydrate — a restored unsaved edit saves as an edit does', () => {

  it('edge: a live unsaved edit kept over the snapshot keeps its own autosave tick', async () => {
    vi.useFakeTimers();
    try {
      const platform = mockPlatform();
      const docs = wiredStore(platform);
      const write = echoWrite();
      docs.setFileWrite(write);
      const id: string = docs.openMkdn(doc({ mkdn: 'live edits', isDirty: true }));
      docs.scheduleSave(id);
      platform.fs.readTextFile = vi.fn().mockImplementation((p: string) =>
                                                              p.endsWith('documents.json')
                                                                ? Promise.resolve(JSON.stringify({ [id]: doc({ mkdn: 'snapshot edits', isDirty: true }) }))
                                                                : Promise.resolve('disk content')
                                                            );
      await vi.advanceTimersByTimeAsync(1500);
      await docs.hydrate('/vault/.tendr');
      await vi.advanceTimersByTimeAsync(600);
      expect(write).toHaveBeenCalledTimes(1);
      expect(write.mock.calls[0][1]).toBe('live edits');
    } finally { vi.useRealTimers(); }
  });

});

// load (typing race)

describe('documents.load — never overwrites text typed while its disk reads are in flight', () => {

  // hydrate replaces the store from the snapshot, then re-reads each open doc from disk. The
  // reads are awaited: a keystroke that lands between the replace and a read's return dirties
  // the doc AFTER the dirty set was taken. A reload lands on a clean buffer only.
  const snapshotDoc = (): MkdnDoc => doc({ mkdn: 'snapshot', isDirty: false, base: 'snapshot' });

  /** the mock disk: documents.json holds `snapshot`; the note's read waits until the test settles it */
  function deferredDisk(platform: ReturnType<typeof mockPlatform>, snapshot: Record<string, MkdnDoc>) {
    let settle: { resolve: (text: string) => void; reject: (error: Error) => void } = { resolve: (): void => {}, reject: (): void => {} };
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string): Promise<string> =>
      p.endsWith('documents.json')
        ? Promise.resolve(JSON.stringify(snapshot))
        : new Promise<string>((resolve: (text: string) => void, reject: (error: Error) => void): void => { settle = { resolve, reject }; }));
    return {
      /** resolves once the note's read is in flight */
      reading: (): Promise<void> => vi.waitFor((): void => { expect(platform.fs.readTextFile).toHaveBeenCalledWith('/vault/note.md'); }),
      resolve: (text: string): void => settle.resolve(text),
      reject: (error: Error): void => settle.reject(error),
    };
  }

  it('hydrate: text typed while a note\'s read is pending stays, dirty, based on the snapshot text', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'snapshot', isDirty: false }));
    const disk = deferredDisk(platform, { [id]: snapshotDoc() });

    const hydrating: Promise<void> = docs.hydrate('/vault/.tendr');
    await disk.reading();
    docs.updateMkdn(id, 'snapshot + typed');   // the user types while the note's read is in flight
    disk.resolve('moved on disk');
    await hydrating;

    const after: MkdnDoc = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('snapshot + typed');
    expect(after.isDirty).toBe(true);
    // the next save meets the moved disk as a conflict, never as an overwrite
    expect(after.base).toBe('snapshot');
  });

  it('hydrate: text typed while the note\'s stat is pending stays, dirty', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'snapshot', isDirty: false }));
    platform.fs.readTextFile = vi.fn().mockImplementation((p: string): Promise<string> =>
      Promise.resolve(p.endsWith('documents.json') ? JSON.stringify({ [id]: snapshotDoc() }) : 'moved on disk'));
    let release: () => void = (): void => {};
    platform.fs.stat = vi.fn().mockImplementation((): Promise<{ mtime: number }> =>
      new Promise<{ mtime: number }>((resolve: (stat: { mtime: number }) => void): void => { release = (): void => resolve({ mtime: 7 }); }));

    const hydrating: Promise<void> = docs.hydrate('/vault/.tendr');
    await vi.waitFor((): void => { expect(platform.fs.stat).toHaveBeenCalledWith('/vault/note.md'); });
    docs.updateMkdn(id, 'snapshot + typed');   // the user types after the read, while the stat is in flight
    release();
    await hydrating;

    const after: MkdnDoc = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('snapshot + typed');
    expect(after.isDirty).toBe(true);
  });

  it('EDGE: hydrate: with the disk unchanged, text typed while the read is pending stays dirty, based on the disk text', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'snapshot', isDirty: false }));
    const disk = deferredDisk(platform, { [id]: snapshotDoc() });

    const hydrating: Promise<void> = docs.hydrate('/vault/.tendr');
    await disk.reading();
    docs.updateMkdn(id, 'snapshot + typed');
    disk.resolve('snapshot');
    await hydrating;

    const after: MkdnDoc = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('snapshot + typed');
    expect(after.isDirty).toBe(true);
    expect(after.base).toBe('snapshot');
  });

  it('FAILURE: hydrate: text typed while the read is pending stays when the read then fails, and the user is told', async () => {
    const platform = mockPlatform();
    (platform.fs as Record<string, unknown>).exists = vi.fn().mockResolvedValue(true);
    const fail: Mock<(title: string, error: unknown) => void> = vi.fn();
    const docs = wiredStore(platform, fail);
    const id: string = docs.openMkdn(doc({ mkdn: 'snapshot', isDirty: false }));
    const disk = deferredDisk(platform, { [id]: snapshotDoc() });

    const hydrating: Promise<void> = docs.hydrate('/vault/.tendr');
    await disk.reading();
    docs.updateMkdn(id, 'snapshot + typed');
    disk.reject(new Error('EACCES: permission denied'));
    await hydrating;

    const after: MkdnDoc = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('snapshot + typed');
    expect(after.isDirty).toBe(true);
    expect(fail).toHaveBeenCalledWith('Could not reload note.md', expect.objectContaining({ message: 'EACCES: permission denied' }));
  });

  it('syncExternal: text typed while a note\'s read is pending stays, dirty, and is not counted as reloaded', async () => {
    const platform = mockPlatform();
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ mkdn: 'buffer', isDirty: false }));
    let release: () => void = (): void => {};
    platform.fs.readTextFile = vi.fn().mockImplementation((): Promise<string> =>
      new Promise<string>((resolve: (text: string) => void): void => { release = (): void => resolve('moved on disk'); }));

    const syncing: Promise<number> = docs.syncExternal();
    await vi.waitFor((): void => { expect(platform.fs.readTextFile).toHaveBeenCalledWith('/vault/note.md'); });
    docs.updateMkdn(id, 'buffer + typed');   // the user types while the note's read is in flight
    release();
    await expect(syncing).resolves.toBe(0);

    const after: MkdnDoc = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('buffer + typed');
    expect(after.isDirty).toBe(true);
  });

});

// mtime stamp

describe('documents.saveFile — mtime rides the write (FileOps.write auto-stamps)', () => {

  // the stamp rides the SAME write the user asked for (no second write, so no save-loop),
  // and only when the doc already declares the attr. saveFile itself no longer stamps:
  // it relays the write and syncs the buffer to the content write() says it wrote.
  const MTIME_LINE_RE: RegExp = /: mtime :: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{2}:\d{2}/;

  it('updates a declared mtime attr in both the written content and the buffer', async () => {
    const docs = wiredStore(mockPlatform());
    const fsWrite = await wireFileOps(docs);

    const id: string = docs.openMkdn(doc({
      mkdn: ': title :: Note\n'
          + ': mtime :: 2026-01-01 00:00:00 +00:00\n'
          + '\n'
          + 'body',
    }));
    await docs.saveFile(id);

    const written: string = fsWrite.mock.calls[0][1];
    expect(written).toMatch(MTIME_LINE_RE);
    expect(written).not.toContain('2026-01-01');
    expect(fsWrite).toHaveBeenCalledTimes(1);  // ONE write carries the stamp
    // buffer matches disk — no phantom dirty state, no external-change conflict
    const stored = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(stored.mkdn).toBe(written);
    expect(stored.isDirty).toBe(false);
  });

  it('fills a blank mtime attr on first save', async () => {
    const docs = wiredStore(mockPlatform());
    const fsWrite = await wireFileOps(docs);

    const id: string = docs.openMkdn(doc({ mkdn: ': mtime ::\n'
                                               + '\n'
                                               + 'body' }));
    await docs.saveFile(id);

    expect(fsWrite.mock.calls[0][1]).toMatch(MTIME_LINE_RE);
  });

  it('leaves content untouched when no mtime attr is declared', async () => {
    const docs = wiredStore(mockPlatform());
    const fsWrite = await wireFileOps(docs);

    const id: string = docs.openMkdn(doc());
    await docs.saveFile(id);

    // the bytes land at a hidden temp beside the note, then rename over it
    expect(fsWrite).toHaveBeenCalledWith(
      expect.stringMatching(/^\/vault\/\.note\.md\.[0-9a-f-]{36}\.tmp$/), 'hi', {});
  });

  it('skips non-markdown paths', async () => {
    const docs = wiredStore(mockPlatform());
    const fsWrite = await wireFileOps(docs);

    const id: string = docs.openMkdn(doc({
      path: '/vault/data.txt', filename: 'data.txt', mkdn: ': mtime :: old\n'
                                                         + '\n'
                                                         + 'body',
    }));
    await docs.saveFile(id);

    expect(fsWrite).toHaveBeenCalledWith(
      expect.stringMatching(/^\/vault\/\.data\.txt\.[0-9a-f-]{36}\.tmp$/),
      ': mtime :: old\n'
    + '\n'
    + 'body',
      {},
    );
  });

  it('skips template files (mention, not use) — blank skeleton lines stay blank', async () => {
    const docs = wiredStore(mockPlatform());
    // the wired gate: /vault/template/t.* matches the config's templateDir + prefix
    const fsWrite = await wireFileOps(docs);

    const mkdn: string = ': mtime ::\n'
                       + '\n'
                       + '# :title\n';
    const id: string = docs.openMkdn(doc({
      path: '/vault/template/t.book.md', filename: 't.book.md', mkdn,
    }));
    await docs.saveFile(id);

    expect(fsWrite).toHaveBeenCalledWith(
      expect.stringMatching(/^\/vault\/template\/\.t\.book\.md\.[0-9a-f-]{36}\.tmp$/), mkdn, {});
  });

  it('a stamped return with typing mid-save never clobbers the newer buffer', async () => {
    // the 2026-08-29 corruption guard, now with write() returning DIFFERENT (stamped)
    // content: the stamped snapshot must still lose to keystrokes typed during the await.
    const docs = wiredStore(mockPlatform());
    let release: () => void = () => {};
    const fileWrite = vi.fn().mockImplementation((_p: string, c: string): Promise<string> =>
                                                   new Promise<string>((resolve) => { release = () => resolve(': mtime :: NOW\n'
                                                                                                            + '\n' + c); })
                                                 );
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc({ mkdn: 'hello' }));
    const saving: Promise<string | undefined> = docs.saveFile(id);
    docs.updateMkdn(id, 'hello world');  // user types while the write is in flight
    release();
    await saving;

    const after = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(after.mkdn).toBe('hello world');  // NOT rolled back to the stamped snapshot
    expect(after.isDirty).toBe(true);        // newer content still needs saving
  });

});

// saveFile (result)

describe('documents.saveFile — resolves with the text now on disk, undefined when nothing reached it', () => {

  // a caller that holds other buffers on the file (the header append through a dirty tab)
  // bases them on what the save wrote, stamp included, not on the text it sent
  it('a quiet save resolves with the written text, stamp included', async () => {
    const docs = wiredStore(mockPlatform());
    const fsWrite = await wireFileOps(docs);

    const id: string = docs.openMkdn(doc({
      mkdn: ': mtime :: 2026-01-01 00:00:00 +00:00\n'
          + '\n'
          + 'body',
    }));
    const written: string | undefined = await docs.saveFile(id);

    expect(written).toBe(fsWrite.mock.calls[0][1]);
    expect(written).not.toContain('2026-01-01');
  });

  it('a save with typing in flight resolves with the text it wrote, not the newer buffer', async () => {
    const docs = wiredStore(mockPlatform());
    let releaseWrite: () => void = () => {};
    const fileWrite = vi.fn().mockImplementation((_p: string, c: string) =>
                                                   new Promise<string>((resolve) => { releaseWrite = () => resolve(c); })
                                                 );
    docs.setFileWrite(fileWrite);

    const id: string = docs.openMkdn(doc({ mkdn: 'hello' }));
    const saving: Promise<string | undefined> = docs.saveFile(id);
    docs.updateMkdn(id, 'hello world');
    releaseWrite();

    await expect(saving).resolves.toBe('hello');
  });

  it('a write that reached disk but could not finish resolves with the text the disk holds', async () => {
    const docs = wiredStore(mockPlatform());
    docs.setFileWrite(vi.fn().mockRejectedValue(new synthesis.OutOfSyncError('/vault/note.md', 'hi stamped', new Error('index'))));

    const id: string = docs.openMkdn(doc());

    await expect(docs.saveFile(id)).resolves.toBe('hi stamped');
  });

  it('edge: an unknown id has nothing to write: resolves undefined', async () => {
    const docs = wiredStore(mockPlatform());
    docs.setFileWrite(echoWrite());

    await expect(docs.saveFile('nope')).resolves.toBeUndefined();
  });

  it('edge: a pathless doc has nowhere to write: resolves undefined', async () => {
    const docs = wiredStore(mockPlatform());
    const fileWrite = echoWrite();
    docs.setFileWrite(fileWrite);

    const id: string = docs.newDocument();

    await expect(docs.saveFile(id)).resolves.toBeUndefined();
    expect(fileWrite).not.toHaveBeenCalled();
  });

  it('error: a failed write reached no disk: resolves undefined', async () => {
    const docs = wiredStore(mockPlatform());
    docs.setFileWrite(vi.fn().mockRejectedValue(new Error('disk full')));

    const id: string = docs.openMkdn(doc());

    await expect(docs.saveFile(id)).resolves.toBeUndefined();
  });

  it('error: a refused save (the disk moved off the buffer) resolves undefined', async () => {
    const docs = wiredStore(mockPlatform());
    docs.setFileWrite(vi.fn().mockRejectedValue(new synthesis.FileChangedError('/vault/note.md')));

    const id: string = docs.openMkdn(doc());

    await expect(docs.saveFile(id)).resolves.toBeUndefined();
    expect((get(docs) as Record<string, MkdnDoc>)[id].isConflicted).toBe(true);
  });

});

// load (reset)

describe('documents.load — resets on a vault with no saved documents.json', () => {

  it("clears stale tabs instead of keeping the previous vault's (leak fix)", async () => {
    const platform = mockPlatform();
    // a new/never-opened vault has no documents.json → the read rejects
    platform.fs.readTextFile = vi.fn().mockRejectedValue(new Error('ENOENT'));
    const docs = wiredStore(platform);

    // vault A left an open tab in the (singleton) store
    docs.openMkdn(doc());
    expect(Object.keys(get(docs) as Record<string, MkdnDoc>)).toHaveLength(1);

    // switch to vault B (no documents.json) → must reset to empty, not keep A's tab
    await docs.hydrate('/vaultB/.tendr');
    expect(get(docs)).toEqual({});
    expect(logged('warn')).not.toHaveLength(0); // logs the reset-to-empty (graceful degradation)
  });

});

// pruneExcept

describe('documents.pruneExcept — drop docs no tab / reopen-buffer references', () => {

  it('deletes orphaned docs and keeps referenced ones', () => {
    const docs = wiredStore(mockPlatform());
    const idA: string = docs.openMkdn(doc({ isDirty: false }));
    const idB: string = docs.openMkdn(doc({ isDirty: false, path: '/vault/b.md', filename: 'b.md' }));

    const pruned: string[] = docs.pruneExcept(new Set([idA]));

    const store = get(docs) as Record<string, MkdnDoc>;
    expect(store[idA]).toBeDefined();   // referenced by a live tab
    expect(store[idB]).toBeUndefined(); // orphan → pruned
    expect(pruned).toEqual([idB]);
  });

  it('retains a dirty orphan (no silent loss of unsaved edits)', () => {
    const docs = wiredStore(mockPlatform());
    const idDirty: string = docs.openMkdn(doc({ isDirty: true }));

    const pruned: string[] = docs.pruneExcept(new Set()); // nothing referenced

    expect((get(docs) as Record<string, MkdnDoc>)[idDirty]).toBeDefined();
    expect(pruned).not.toContain(idDirty);
  });

  it('is a no-op when every doc is referenced', () => {
    const docs = wiredStore(mockPlatform());
    const idA: string = docs.openMkdn(doc({ isDirty: false }));
    const idB: string = docs.openMkdn(doc({ isDirty: false, path: '/vault/b.md', filename: 'b.md' }));

    const pruned: string[] = docs.pruneExcept(new Set([idA, idB]));

    expect(pruned).toEqual([]);
    const store = get(docs) as Record<string, MkdnDoc>;
    expect(store[idA]).toBeDefined();
    expect(store[idB]).toBeDefined();
  });

});

// autosave contract (M2)

describe('documents autosave — scheduleSave / flush / flushAll', () => {

  // the debounced write-to-disk policy moved OUT of Editor.svelte into here, so every
  // editor surface (multiplex, zen) shares one timing + one dirty/path/deleted gate.
  const wired = () => {
    const docs = wiredStore(mockPlatform());
    const fileWrite = echoWrite();
    docs.setFileWrite(fileWrite);
    return { docs, fileWrite };
  };

  it('scheduleSave debounces — rapid schedules collapse to one save after the delay', async () => {
    vi.useFakeTimers();
    try {
      const { docs, fileWrite } = wired();
      const id: string = docs.openMkdn(doc({ isDirty: true }));
      docs.scheduleSave(id);
      docs.scheduleSave(id);
      docs.scheduleSave(id);
      expect(fileWrite).not.toHaveBeenCalled();          // nothing writes eagerly
      await vi.advanceTimersByTimeAsync(2000);
      expect(fileWrite).toHaveBeenCalledTimes(1);         // one write, debounced
    } finally { vi.useRealTimers(); }
  });

  it('scheduleSave respects the gate — a clean doc never writes when its timer fires', async () => {
    vi.useFakeTimers();
    try {
      const { docs, fileWrite } = wired();
      const id: string = docs.openMkdn(doc({ isDirty: false }));
      docs.scheduleSave(id);
      await vi.advanceTimersByTimeAsync(2000);
      expect(fileWrite).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('flush(id) forces the pending save now and cancels the timer (no double-write)', async () => {
    vi.useFakeTimers();
    try {
      const { docs, fileWrite } = wired();
      const id: string = docs.openMkdn(doc({ isDirty: true }));
      docs.scheduleSave(id);
      await docs.flush(id);
      expect(fileWrite).toHaveBeenCalledTimes(1);         // saved immediately
      await vi.advanceTimersByTimeAsync(2000);
      expect(fileWrite).toHaveBeenCalledTimes(1);         // cancelled timer didn't re-fire
    } finally { vi.useRealTimers(); }
  });

  it('flush(id) saves a dirty doc even with no pending timer (unmount safety)', async () => {
    const { docs, fileWrite } = wired();
    const id: string = docs.openMkdn(doc({ isDirty: true }));
    await docs.flush(id);                                 // never scheduled
    expect(fileWrite).toHaveBeenCalledTimes(1);
  });

  it('a timer save that cannot start tells the user', async () => {
    vi.useFakeTimers();
    try {
      const fail: Mock<(title: string, error: unknown) => void> = vi.fn<(title: string, error: unknown) => void>();
      const docs = wiredStore(mockPlatform(), fail);
      docs.scheduleSave(docs.openMkdn(doc({ isDirty: true })));
      await vi.advanceTimersByTimeAsync(2000);
      expect(fail).toHaveBeenCalledWith('Could not save "note.md"', expect.any(Error));
    } finally { vi.useRealTimers(); }
  });

  it('flush(id) rejects when the save cannot start, so its caller can tell the user', async () => {
    const fail: Mock<(title: string, error: unknown) => void> = vi.fn<(title: string, error: unknown) => void>();
    const docs = wiredStore(mockPlatform(), fail);
    const id: string = docs.openMkdn(doc({ isDirty: true }));
    await expect(docs.flush(id)).rejects.toThrow(/FileOps not wired/);
    expect(fail).not.toHaveBeenCalled();
  });

  it('flushAll() rejects when a save cannot start, so the app close can refuse', async () => {
    const fail: Mock<(title: string, error: unknown) => void> = vi.fn<(title: string, error: unknown) => void>();
    const docs = wiredStore(mockPlatform(), fail);
    docs.openMkdn(doc({ isDirty: true }));
    await expect(docs.flushAll()).rejects.toThrow(/FileOps not wired/);
    expect(fail).not.toHaveBeenCalled();
  });

  it('flushAll() saves every dirty doc (quit flush), skips clean, clears timers', async () => {
    vi.useFakeTimers();
    try {
      const { docs, fileWrite } = wired();
      const a: string = docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a.md' }));
      docs.openMkdn(doc({ isDirty: true, path: '/vault/b.md', filename: 'b.md' })); // dirty, never scheduled
      docs.openMkdn(doc({ isDirty: false, path: '/vault/c.md', filename: 'c.md' })); // clean
      docs.scheduleSave(a);
      await docs.flushAll();
      const paths: string[] = fileWrite.mock.calls.map((c: unknown[]) => c[0] as string).sort();
      expect(paths).toEqual(['/vault/a.md', '/vault/b.md']);  // both dirty, not the clean one
      await vi.advanceTimersByTimeAsync(2000);
      expect(fileWrite).toHaveBeenCalledTimes(2);              // a's timer was cleared
    } finally { vi.useRealTimers(); }
  });

});

// flush before a write plan

describe('documents.flushForPlan — a plan runs over what the buffers hold', () => {

  const wired = (write: (path: string, content: string) => Promise<string>) => {
    const docs = wiredStore(mockPlatform());
    docs.setFileWrite(write);
    return docs;
  };

  it('writes every dirty doc', async () => {
    const fileWrite = echoWrite();
    const docs = wired(fileWrite);
    docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a' }));
    await docs.flushForPlan();
    expect(fileWrite).toHaveBeenCalledTimes(1);
  });

  it('a conflicted doc does not refuse: it waits for the user', async () => {
    const docs = wired(vi.fn().mockRejectedValue(new synthesis.FileChangedError('/vault/a.md')));
    docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a' }));
    await expect(docs.flushForPlan()).resolves.toBeUndefined();
  });

  it('an earlier failure that this flush fixes does not refuse', async () => {
    const fileWrite = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockImplementation(async (_p: string, c: string) => c);
    const docs = wired(fileWrite);
    const id: string = docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a' }));
    await docs.save(id);
    await expect(docs.flushForPlan()).resolves.toBeUndefined();
  });

  it('FAILURE: a failed write rejects, naming the file and the error', async () => {
    const docs = wired(vi.fn().mockRejectedValue(new Error('disk full')));
    docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a' }));
    await expect(docs.flushForPlan()).rejects.toThrow(/\/vault\/a\.md.*disk full/);
  });

  it('a failed doc that closed since does not refuse', async () => {
    const docs = wired(vi.fn().mockRejectedValue(new Error('disk full')));
    const id: string = docs.openMkdn(doc({ isDirty: true, path: '/vault/a.md', filename: 'a' }));
    await docs.save(id);
    docs.discard(id);
    docs.pruneExcept(new Set());
    await expect(docs.flushForPlan()).resolves.toBeUndefined();
  });

});

// syncExternal (disk-vs-buffer)

describe('documents.syncExternal — reconcile open buffers against disk', () => {

  it('re-reads a clean doc whose on-disk content changed and counts it', async () => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockResolvedValue('new from disk');
    platform.fs.stat = vi.fn().mockResolvedValue({ mtime: 42 });
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ isDirty: false, mkdn: 'old' }));

    const n: number = await docs.syncExternal();

    expect(n).toBe(1);
    const d = (get(docs) as Record<string, MkdnDoc>)[id];
    expect(d.mkdn).toBe('new from disk');
    expect(d.isDirty).toBe(false);
    expect(d.lastModified).toBe(42);
  });

  it('skips a DIRTY doc (local edits win) — never reads it', async () => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockResolvedValue('disk');
    const docs = wiredStore(platform);
    docs.openMkdn(doc({ isDirty: true, mkdn: 'buffer' }));

    const n: number = await docs.syncExternal();

    expect(n).toBe(0);
    expect(platform.fs.readTextFile).not.toHaveBeenCalled();
  });

  it('counts nothing when on-disk content is unchanged', async () => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockResolvedValue('same');
    const docs = wiredStore(platform);
    docs.openMkdn(doc({ isDirty: false, mkdn: 'same' }));

    expect(await docs.syncExternal()).toBe(0);
  });

  it('a media doc stays as it is, since read refuses it', async () => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockResolvedValue('never');
    const docs = createDocumentsStore(asPlatform(platform), vi.fn());
    docs.setFileRead(async () => { throw new Error('read: "pic.png" is media, not text'); });
    const id: string = docs.openMkdn(doc({ path: '/vault/pic.png', filename: 'pic.png', isDirty: false, mkdn: '' }));

    await expect(docs.syncExternal()).resolves.toBe(0);
    expect((get(docs) as Record<string, MkdnDoc>)[id].mkdn).toBe('');
  });

  it('failure: an unwired read says so, past the per-doc catch', async () => {
    const docs = createDocumentsStore(asPlatform(mockPlatform()), vi.fn());
    docs.openMkdn(doc({ isDirty: false }));

    await expect(docs.syncExternal()).rejects.toThrow(/setFileRead/);
  });

  it('tolerates a disappeared file (read throws) — no throw, leaves the doc', async () => {
    const platform = mockPlatform();
    platform.fs.readTextFile = vi.fn().mockRejectedValue(new Error('ENOENT'));
    (platform.fs as Record<string, unknown>).exists = vi.fn().mockResolvedValue(false);
    const docs = wiredStore(platform);
    const id: string = docs.openMkdn(doc({ isDirty: false, mkdn: 'keep' }));

    await expect(docs.syncExternal()).resolves.toBe(0);
    expect((get(docs) as Record<string, MkdnDoc>)[id].mkdn).toBe('keep');
  });

});

// persist (session snapshot)

describe('documents.persist — session snapshot write', () => {

  // §4 (error-masking audit): persist() fires platform.fs.writeTextFile INSIDE a sync
  // store update() callback and never awaits it — the try/catch around it can NEVER see
  // the failure, so a crash-after-edit can silently lose the session snapshot today.
  it.todo('§4: persist() reads state via get(), AWAITS the write, and propagates failure');

});
