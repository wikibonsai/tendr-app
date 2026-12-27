/**
 * workspace persistence — storage tier. Sibling workspace.spec.ts pins the
 * load/save orchestration over createMemoryStorage; this file pins the fs adapter
 * (createFsStorage) incl. its failure paths, the load() guard against a throwing
 * storage, readCache on degenerate input, and pruneOrphanStates directly
 */
import { describe, it, expect, vi, type Mock } from 'vitest';
import {
  createWorkspacePersistence,
  createFsStorage,
  readCache,
  pruneOrphanStates,
  type LayoutStorage,
} from '$lib/gui/workspace/workspace';
import { createStateFiles, type StateFiles, type StateFileSave } from '$lib/gui/state/state-files';
import { logged } from '../../fixtures/logged';

/** the save failure as the storage sees it: the toast store owns the once-per-failure rule */
interface FakeStanding {
  fail: Mock<(error: unknown) => void>;
  clear: Mock<() => void>;
}
function fakeStanding(): FakeStanding {
  return { fail: vi.fn<(error: unknown) => void>(), clear: vi.fn<() => void>() };
}

function mockPlatform() {
  return {
    path: { join: vi.fn((...p: string[]) => Promise.resolve(p.join('/'))) },
  };
}
const asPlatform = (p: ReturnType<typeof mockPlatform>) =>
  p as unknown as Parameters<typeof createFsStorage>[0];

/** the state-file keeper as the storage sees it: `read` and `save` are vi.fn's a test can make return a conflict or reject */
interface FakeFiles {
  read: Mock<StateFiles['read']>;
  save: Mock<StateFiles['save']>;
  forget: Mock<StateFiles['forget']>;
  setWrite: Mock<StateFiles['setWrite']>;
}
function fakeFiles(disk: string | null = '{}'): FakeFiles {
  return {
    read: vi.fn<StateFiles['read']>(async (): Promise<string | null> => disk),
    save: vi.fn<StateFiles['save']>(async (): Promise<StateFileSave> => ({ conflict: false })),
    forget: vi.fn<StateFiles['forget']>(),
    setWrite: vi.fn<StateFiles['setWrite']>(),
  };
}

/** the real keeper over a disk held as a map of path to text, so an outside edit is a plain `disk.set` */
function realFiles(initial: Record<string, string>): { disk: Map<string, string>; files: StateFiles } {
  const disk: Map<string, string> = new Map(Object.entries(initial));
  const files: StateFiles = createStateFiles({
    exists: async (path: string): Promise<boolean> => disk.has(path),
    readTextFile: async (path: string): Promise<string> => {
      const text: string | undefined = disk.get(path);
      if (text === undefined) throw new Error(`ENOENT: ${path}`);
      return text;
    },
  });
  files.setWrite(async (batch: { path: string; content: string }[]): Promise<void> => {
    for (const file of batch) disk.set(file.path, file.content);
  });
  return { disk, files };
}

const MULTIPLEX: string = '/vault/.tendr/multiplex.json';
const noReport = (): void => {};
/** the save failure's message for a multiplex.json the app cannot load */
const UNPARSED: RegExp = /^\/vault\/\.tendr\/multiplex\.json does not parse \(.+\); the layout is not saved until the file parses$/;

function mockModel() {
  return {
    snapshotLayout: vi.fn(() => ({
      root: { type: 'root', id: 'r', children: [] },
      items: [],
      contextSplit: true,
      contextWebSplit: true,
      tagsSeeded: true,
    })),
    applyLayout: vi.fn(),
    resetLayout: vi.fn(),
    getWindowSize: vi.fn(() => null),
    setWindowSize: vi.fn(),
    getWindowFullscreen: vi.fn(() => false),
    setWindowFullscreen: vi.fn(),
  };
}

// fs adapter

describe('createFsStorage', () => {

  it('read parses <configPath>/multiplex.json through the state-file keeper', async () => {
    const files = fakeFiles('{"root":{"id":"r"}}');
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', fakeStanding(), files);

    await expect(storage.read()).resolves.toEqual({ root: { id: 'r' } });
    expect(files.read).toHaveBeenCalledWith(MULTIPLEX);
  });

  it('read returns null for a missing file (first open), with nothing to warn about', async () => {
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', fakeStanding(), fakeFiles(null));

    await expect(storage.read()).resolves.toBeNull();
    expect(logged('warn')).toEqual([]);
  });

  it('write hands the cache as pretty JSON to the keeper at the same path', async () => {
    const files = fakeFiles();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', fakeStanding(), files);

    await expect(storage.write({ root: { id: 'r' }, items: [] })).resolves.toEqual({ conflict: false });

    const [path, content] = files.save.mock.calls[0] as [string, string];
    expect(path).toBe(MULTIPLEX);
    expect(content).toBe(JSON.stringify({ root: { id: 'r' }, items: [] }, null, 2));
  });

  // the file on disk wins: the storage writes nothing and names the file, so the
  // persistence layer can load it in place of the layout it was about to save
  it('a conflict resolves with the file, writes nothing, and leaves any save failure standing', async () => {
    const files = fakeFiles();
    files.save.mockResolvedValueOnce({ conflict: true, disk: '{"items":[{"type":"Knowtree"}]}' });
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.write({ root: null })).resolves.toEqual({ conflict: true, file: MULTIPLEX });
    expect(save.clear).not.toHaveBeenCalled();
    expect(save.fail).not.toHaveBeenCalled();
  });

  // failure tier — the cache is a documented throwaway ("reopen my last state"),
  // so an unreadable file degrades to "nothing saved" (null) WITH a warn. That
  // null is the same value as a legitimately-missing first-open cache — accepted
  // here because the docstring names the throwaway-cache design explicitly.
  it('read returns null + warns when the file cannot be read', async () => {
    const files = fakeFiles();
    files.read.mockRejectedValueOnce(new Error('EACCES'));
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', fakeStanding(), files);

    await expect(storage.read()).resolves.toBeNull();
    expect(logged('warn')).toContainEqual(expect.objectContaining({ tag: '[workspace]', args: ['failed to read multiplex.json:', expect.any(Error)] }));
  });

  // text the app cannot load is never written over: the keeper forgets it so the next save
  // is a conflict, and the user hears which file does not parse and that the layout is not saved
  it('read on text that does not parse loads nothing, forgets the file, and reports it through the save failure', async () => {
    const files = fakeFiles('{corrupt');
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.read()).resolves.toBeNull();
    expect(files.forget).toHaveBeenCalledWith(MULTIPLEX);
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
  });

  it('a conflict whose disk text does not parse writes nothing, forgets the file, reports it, and resolves as no conflict: nothing loads', async () => {
    const files = fakeFiles();
    files.save.mockResolvedValueOnce({ conflict: true, disk: '{"items": [' });
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.write({ root: null })).resolves.toEqual({ conflict: false });
    expect(files.forget).toHaveBeenCalledWith(MULTIPLEX);
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
    expect(save.clear).not.toHaveBeenCalled();
  });

  it('EDGE: a conflict whose file was removed outside the app stays a conflict: the persistence layer resets the layout', async () => {
    const files = fakeFiles();
    files.save.mockResolvedValueOnce({ conflict: true, disk: null });
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.write({ root: null })).resolves.toEqual({ conflict: true, file: MULTIPLEX });
    expect(files.forget).not.toHaveBeenCalled();
    expect(save.fail).not.toHaveBeenCalled();
  });

  it('a write that works ends any save failure', async () => {
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, fakeFiles());
    await storage.write({ root: null });
    expect(save.clear).toHaveBeenCalledTimes(1);
    expect(save.fail).not.toHaveBeenCalled();
  });

  // a lost layout save means "reopen my last state" quietly stops working
  it('FAILURE: a failed write reports the original error and never throws', async () => {
    const files = fakeFiles();
    const error: Error = new Error('disk full');
    files.save.mockRejectedValue(error);
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.write({ root: null })).resolves.toEqual({ conflict: false });
    expect(save.fail).toHaveBeenCalledWith(error);
    expect(save.clear).not.toHaveBeenCalled();
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[workspace]' }));
  });

  // the keeper reads the file before it writes; that read failing is a save failure, never "no file"
  it('FAILURE: a read error during the save check reports the original error, and nothing is written', async () => {
    const files = fakeFiles();
    const error: Error = new Error('EACCES: multiplex.json');
    files.save.mockRejectedValueOnce(error);
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);

    await expect(storage.write({ root: null })).resolves.toEqual({ conflict: false });
    expect(save.fail).toHaveBeenCalledWith(error);
  });

  it('EDGE: failing writes report each time, and the next working write ends the failure', async () => {
    const files = fakeFiles();
    const error: Error = new Error('disk full');
    files.save.mockRejectedValueOnce(error).mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ conflict: false });
    const save = fakeStanding();
    const storage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);
    await storage.write({ root: null });
    await storage.write({ root: null });
    expect(save.fail).toHaveBeenCalledTimes(2);
    await storage.write({ root: null });   // works
    expect(save.clear).toHaveBeenCalledTimes(1);
  });

});

// a conflict: the file on disk replaces the layout the app was about to save

describe('createWorkspacePersistence — save when the storage reports a conflict', () => {

  const outside = {
    root: { type: 'root', id: 'r', children: [] },
    items: [{ id: 'a', type: 'Knowtree', title: 'tree' }],
    contextSplit: true,
    contextWebSplit: true,
    tagsSeeded: true,
  };

  function conflictStorage(disk: unknown): LayoutStorage {
    return {
      read: vi.fn().mockResolvedValue(disk),
      write: vi.fn().mockResolvedValue({ conflict: true, file: MULTIPLEX }),
    };
  }

  it('loads the file\'s layout in place of its own and notifies the user once, naming the file in plain text', async () => {
    const model = mockModel();
    const vs = { dump: vi.fn(() => ({})), restore: vi.fn() };
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const ws = createWorkspacePersistence({ storage: conflictStorage(outside), model: model as any, viewStates: vs, report });

    await ws.save();

    expect(model.applyLayout).toHaveBeenCalledTimes(1);
    expect(model.applyLayout.mock.calls[0][0]).toMatchObject({ items: outside.items });
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0][0]).toBe('multiplex.json changed outside the app');
    expect(report.mock.calls[0][1]).toBe(`${MULTIPLEX}: loaded the file's version; the app's unsaved layout changes were not written`);
  });

  it('EDGE: a file removed outside the app resets the layout to the default', async () => {
    const model = mockModel();
    const vs = { dump: vi.fn(() => ({})), restore: vi.fn() };
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const ws = createWorkspacePersistence({ storage: conflictStorage(null), model: model as any, viewStates: vs, report });

    await ws.save();

    expect(model.resetLayout).toHaveBeenCalledTimes(1);
    expect(model.applyLayout).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('a write that went through loads nothing and tells no one', async () => {
    const storage: LayoutStorage = { read: vi.fn(), write: vi.fn().mockResolvedValue({ conflict: false }) };
    const model = mockModel();
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: { dump: () => ({}), restore: () => {} }, report });

    await ws.save();

    expect(storage.read).not.toHaveBeenCalled();
    expect(model.applyLayout).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

});

// a layout file that does not parse, over the fs storage and the real keeper

describe('createWorkspacePersistence over createFsStorage — a multiplex.json that does not parse', () => {

  const outside: string = JSON.stringify({
    root: { type: 'root', id: 'r', children: [] },
    items: [{ id: 'a', type: 'Knowtree', title: 'tree' }],
    contextSplit: true,
    contextWebSplit: true,
    tagsSeeded: true,
  });
  const broken: string = '{"root": {"id": "r"}, "items": [';

  function fsWorkspace(files: StateFiles, save: FakeStanding, report: Mock<(title: string, detail: string) => void>) {
    const model = mockModel();
    const storage: LayoutStorage = createFsStorage(asPlatform(mockPlatform()), '/vault/.tendr', save, files);
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: { dump: vi.fn(() => ({})), restore: vi.fn() }, report });
    return { ws, model };
  }

  it('a file edited outside the app into text that does not parse is never written over, and the user is told which file and why', async () => {
    const { disk, files } = realFiles({ [MULTIPLEX]: outside });
    const save = fakeStanding();
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const { ws, model } = fsWorkspace(files, save, report);
    await ws.load();
    disk.set(MULTIPLEX, broken);   // an outside edit the app cannot load

    await ws.save();
    await ws.save();

    expect(disk.get(MULTIPLEX)).toBe(broken);
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
    expect(save.clear).not.toHaveBeenCalled();
    // nothing loaded: no "loaded the file's version", and the app's layout stands
    expect(report).not.toHaveBeenCalled();
    expect(model.resetLayout).not.toHaveBeenCalled();
    expect(model.applyLayout).toHaveBeenCalledTimes(1);
  });

  it('opening a vault whose file does not parse starts from the default layout, tells the user, and never writes over the file', async () => {
    const { disk, files } = realFiles({ [MULTIPLEX]: broken });
    const save = fakeStanding();
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const { ws, model } = fsWorkspace(files, save, report);

    await ws.load();
    await ws.save();

    expect(model.resetLayout).toHaveBeenCalledTimes(1);
    expect(model.applyLayout).not.toHaveBeenCalled();
    expect(disk.get(MULTIPLEX)).toBe(broken);
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
    expect(report).not.toHaveBeenCalled();
  });

  it('once the file parses again, the next save loads it in place of the app\'s layout, and the one after writes', async () => {
    const { disk, files } = realFiles({ [MULTIPLEX]: broken });
    const save = fakeStanding();
    const report: Mock<(title: string, detail: string) => void> = vi.fn();
    const { ws, model } = fsWorkspace(files, save, report);
    await ws.load();
    disk.set(MULTIPLEX, outside);   // the user fixes the file

    await ws.save();
    expect(disk.get(MULTIPLEX)).toBe(outside);
    expect(model.applyLayout).toHaveBeenCalledTimes(1);
    expect(model.applyLayout.mock.calls[0][0]).toMatchObject({ items: JSON.parse(outside).items });
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0][0]).toBe('multiplex.json changed outside the app');

    await ws.save();
    expect(JSON.parse(disk.get(MULTIPLEX) ?? '').items).toEqual([]);   // the mock model's own layout
    expect(save.clear).toHaveBeenCalledTimes(1);
  });

});

// load() guard

describe('createWorkspacePersistence — load() against a failing storage', () => {

  it('a storage.read() rejection is caught: warn, layout untouched, NO reset', async () => {
    // a read FAILURE is not a read MISS: only `null` (nothing saved) resets the
    // layout — a throwing storage leaves the current layout standing.
    const storage: LayoutStorage = {
      read: vi.fn().mockRejectedValue(new Error('io error')),
      write: vi.fn(),
    };
    const model = mockModel();
    const vs = { dump: vi.fn(), restore: vi.fn() };
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: vs, report: noReport });

    await expect(ws.load()).resolves.toBeUndefined();

    expect(logged('warn')).toContainEqual(expect.objectContaining({ tag: '[workspace]', args: ['failed to load layout:', expect.any(Error)] }));
    expect(model.resetLayout).not.toHaveBeenCalled();
    expect(model.applyLayout).not.toHaveBeenCalled();
    expect(vs.restore).not.toHaveBeenCalled();
  });

  it('save() PROPAGATES a storage.write() rejection (memory seam can fail)', async () => {
    const storage: LayoutStorage = {
      read: vi.fn().mockResolvedValue(null),
      write: vi.fn().mockRejectedValue(new Error('write refused')),
    };
    const model = mockModel();
    const ws = createWorkspacePersistence({
      storage, model: model as any, viewStates: { dump: () => ({}), restore: () => {} }, report: noReport,
    });

    await expect(ws.save()).rejects.toThrow(/write refused/);
  });

});

// readCache degenerate input

describe('readCache — degenerate input', () => {

  it('null / undefined raw yields all defaults', () => {
    for (const raw of [null, undefined]) {
      const cache = readCache(raw);
      expect(cache.root).toBeNull();
      expect(cache.items).toEqual([]);
      expect(cache.viewStates).toBeNull();
      expect(cache.windowSize).toBeNull();
      expect(cache.windowFullscreen).toBe(false);
      expect(cache.contextSplit).toBe(false);
      expect(cache.contextWebSplit).toBe(false);
      expect(cache.tagsSeeded).toBe(false);
    }
  });

  it('a non-array items collapses to []', () => {
    expect(readCache({ root: {}, items: { not: 'an array' } }).items).toEqual([]);
  });

  it('tagsSeeded passes through only as literal true', () => {
    expect(readCache({ tagsSeeded: true }).tagsSeeded).toBe(true);
    expect(readCache({ tagsSeeded: 'yes' }).tagsSeeded).toBe(false);
  });

});

// pruneOrphanStates direct

describe('pruneOrphanStates', () => {

  const liveId = '162faa9d-b33e-4170-9282-ac27a997918b';
  const deadId = 'c95d9f98-05b6-4c72-bf7d-cb965c0f69bd';

  it('handles a null/undefined dump (nothing persisted yet)', () => {
    expect(pruneOrphanStates(null as any, [])).toEqual({});
    expect(pruneOrphanStates(undefined as any, [{ id: liveId }])).toEqual({});
  });

  it('keeps non-uuid keys even when unreferenced (per-FILE states)', () => {
    const out = pruneOrphanStates(
      { 'file:note': { scrollFraction: 0.3 }, [deadId]: { collapsed: [] } },
      [],
    );
    expect(out).toEqual({ 'file:note': { scrollFraction: 0.3 } });
  });

  it('drops the literal "null" key a destroy-save once produced', () => {
    expect(pruneOrphanStates({ 'null': { scrollTop: 1 } }, [])).toEqual({});
  });

  it('tolerates layout items without ids (no crash, states pruned as dead)', () => {
    expect(pruneOrphanStates({ [deadId]: { x: 1 } }, [{}, { id: liveId }])).toEqual({});
  });

});
