/**
 * settings store — the load() path-preservation guard. The open vault's path is a
 * runtime fact (vault picker / localStorage); load() must not let a settings.json that
 * lacks a path drop it, or the vault load is stranded (trees stuck on the loader)
 */
import { describe, it, expect, vi, type Mock } from 'vitest';
import { get } from 'svelte/store';
import { createSettingsStore } from '$lib/gui/state/settings';
import { createStateFiles, type StateFiles } from '$lib/gui/state/state-files';
import type { PlatformAdapter } from '$lib/system/types';
import { logged } from '../../fixtures/logged';

type FakeFs = { exists: ReturnType<typeof vi.fn>; readTextFile: ReturnType<typeof vi.fn>; writeTextFile: ReturnType<typeof vi.fn> };

/**
 * fs ops are vi.fn's so a test can make them reject (mockRejectedValueOnce) —
 * defaults stay success-path, so tests that never inject are unchanged. The fixture
 * text is the file at any path, and '' is no file; a write lands here, so a read after
 * it sees what was written
 */
function fakePlatform(fileContent: string): PlatformAdapter & { fs: FakeFs } {
  const written: Map<string, string> = new Map();
  return {
    path: { join: async (...parts: string[]): Promise<string> => parts.join('/') },
    fs: {
      exists: vi.fn(async (path: string): Promise<boolean> => written.has(path) || fileContent !== ''),
      readTextFile: vi.fn(async (path: string): Promise<string> => written.get(path) ?? fileContent),
      writeTextFile: vi.fn(async (path: string, content: string): Promise<void> => { written.set(path, content); }),
    },
  } as unknown as PlatformAdapter & { fs: FakeFs };
}

/** the save failure as the store sees it: the toast store owns the once-per-failure rule */
interface FakeStanding {
  fail: Mock<(error: unknown) => void>;
  clear: Mock<() => void>;
}
function fakeStanding(): FakeStanding {
  return { fail: vi.fn<(error: unknown) => void>(), clear: vi.fn<() => void>() };
}

/** the raw write the app binds, landing each file on the platform's writeTextFile */
function writeTo(platform: PlatformAdapter): (files: { path: string; content: string }[]) => Promise<void> {
  return async (files: { path: string; content: string }[]): Promise<void> => {
    for (const file of files) await platform.fs.writeTextFile(file.path, file.content);
  };
}

/** the state-file keeper over the platform, with the raw write bound as init.ts binds it */
function filesOver(platform: PlatformAdapter): StateFiles {
  const files: StateFiles = createStateFiles({
    exists: (path: string): Promise<boolean> => platform.fs.exists(path),
    readTextFile: (path: string): Promise<string> => platform.fs.readTextFile(path),
  });
  files.setWrite(writeTo(platform));
  return files;
}

/** the store over a fake platform, reading and writing settings.json through the keeper */
function makeStore(
  platform: PlatformAdapter,
  saveFailure: FakeStanding = fakeStanding(),
  report: Mock<(title: string, error: unknown) => void> = vi.fn(),
  notify: Mock<(title: string, detail: string) => void> = vi.fn(),
): ReturnType<typeof createSettingsStore> {
  return createSettingsStore(platform, saveFailure, report, notify, filesOver(platform));
}

const SETTINGS: string = '/my/vault/.tendr/settings.json';

describe('settings store — load', () => {

  it('preserves the runtime path when settings.json has none (the blanked-settings recovery)', async () => {
    const store = makeStore(fakePlatform('{}'), fakeStanding(), vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    expect(get(store).path).toBe('/my/vault');
    // still applies search defaults on the merged result
    expect(get(store).search?.maxResults).toBe(100);
  });

  it('takes the file path (and other fields) when the runtime store has none', async () => {
    const store = makeStore(fakePlatform('{"path":"/disk/vault","theme":"dark"}'), fakeStanding(), vi.fn());
    store.set({} as Settings);
    await store.load('/x');
    expect(get(store).path).toBe('/disk/vault');
    expect(get(store).theme).toBe('dark');
  });

  it('a missing settings.json (first open) keeps the runtime state, with nothing to warn about', async () => {
    const platform = fakePlatform('');
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    expect(get(store).path).toBe('/my/vault');
    expect(platform.fs.readTextFile).not.toHaveBeenCalled();
    expect(logged('warn')).toEqual([]);
  });

  it('an unreadable settings.json keeps the runtime state usable (warn, no throw, no wipe)', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    platform.fs.readTextFile.mockRejectedValueOnce(new Error('EACCES: settings.json'));
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await expect(store.load('/my/vault/.tendr')).resolves.not.toThrow();
    expect(get(store).path).toBe('/my/vault');   // runtime state survives the failed read
    expect(logged('warn')).not.toHaveLength(0);  // logged, not swallowed silently
  });

});

// another build of the app can save a setting in a shape this build cannot read; a
// reader that walks it would throw on every settings change and stall the whole view
describe('settings store — load, a setting saved in another shape', () => {

  it('a list saved as a map is dropped, the rest loads, and the user is told which', async () => {
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(fakePlatform('{"activityBar":{"left":["zen"],"right":["jot"]},"theme":"dark"}'), fakeStanding(), report);
    await store.load('/x');
    expect(get(store).activityBar).toBeUndefined();
    expect(get(store).theme).toBe('dark');
    expect(report).toHaveBeenCalledOnce();
    expect((report.mock.calls[0][1] as Error).message).toContain('"activityBar" was saved as a map, not a list');
  });

  it('a map saved as a list is dropped', async () => {
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(fakePlatform('{"hotkeys":["Mod-k"]}'), fakeStanding(), report);
    await store.load('/x');
    expect(get(store).hotkeys).toBeUndefined();
    expect((report.mock.calls[0][1] as Error).message).toContain('"hotkeys" was saved as a list, not a map');
  });

  it('EDGE: a null map is dropped, and search still gets its defaults', async () => {
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(fakePlatform('{"search":null}'), fakeStanding(), report);
    await store.load('/x');
    expect(get(store).search?.maxResults).toBe(100);
    expect((report.mock.calls[0][1] as Error).message).toContain('"search" was saved as null, not a map');
  });

  it('EDGE: two misshapen settings are named in one report', async () => {
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(fakePlatform('{"activityBar":"zen","views":[]}'), fakeStanding(), report);
    await store.load('/x');
    expect(report).toHaveBeenCalledOnce();
    expect((report.mock.calls[0][1] as Error).message).toMatch(/"activityBar" was saved as a string, not a list.*"views" was saved as a list, not a map/);
  });

  it('settings of the shape this build reads load whole, and nothing is reported', async () => {
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(fakePlatform('{"activityBar":["zen","graph"],"hotkeys":{"search":"Mod-k"}}'), fakeStanding(), report);
    await store.load('/x');
    expect(get(store).activityBar).toEqual(['zen', 'graph']);
    expect(get(store).hotkeys).toEqual({ search: 'Mod-k' });
    expect(report).not.toHaveBeenCalled();
  });

});

describe('settings store — save', () => {

  it('writes the current state as pretty json to <configPath>/settings.json', async () => {
    const platform = fakePlatform('');
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/my/vault', theme: 'dark' } as Settings);
    await store.save('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith(
      '/my/vault/.tendr/settings.json',
      JSON.stringify({ path: '/my/vault', theme: 'dark' }, null, 2),
    );
  });

  it('FAILURE: a failed write rejects with its message (the close path reports it)', async () => {
    const platform = fakePlatform('');
    platform.fs.writeTextFile.mockRejectedValueOnce(new Error('EACCES: settings.json'));
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await expect(store.save('/my/vault/.tendr')).rejects.toThrow('EACCES: settings.json');
  });

});

// the close path's write: it reports through the same save failure as persist, so a
// failing settings.json shows one toast, logs once, and never stops the rest of the save
describe('settings store — an unbound write', () => {

  it('FAILURE: save rejects, naming the missing binding, and writes nothing', async () => {
    const platform = fakePlatform('');
    const unbound: StateFiles = createStateFiles({
      exists: (path: string): Promise<boolean> => platform.fs.exists(path),
      readTextFile: (path: string): Promise<string> => platform.fs.readTextFile(path),
    });
    const store = createSettingsStore(platform, fakeStanding(), vi.fn(), vi.fn(), unbound);
    await expect(store.save('/my/vault/.tendr')).rejects.toThrow('state files: write not wired');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

});

// the file on disk wins: a settings.json the user edited or removed while the app ran is
// loaded in place of the save, and the user gets a notice (not a failure), once per outside change
describe('settings store — a settings.json changed outside the app', () => {

  it('persistTo loads the file\'s settings in place of its own, writes nothing, and notifies the user once', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    const save = fakeStanding();
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, save, report, notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    platform.fs.readTextFile.mockResolvedValue('{"theme":"light"}');
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(get(store).theme).toBe('light');
    expect(get(store).path).toBe('/my/vault');
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0]).toBe('settings.json changed outside the app');
    expect(notify.mock.calls[0][1]).toBe(`${SETTINGS}: loaded the file's version; the app's unsaved settings changes were not written`);
    expect(report).not.toHaveBeenCalled();
    expect(save.fail).not.toHaveBeenCalled();
  });

  it('the app\'s own write is never an outside edit: saves after a save write again, and no one is told', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, fakeStanding(), report, notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    store.set({ ...get(store), theme: 'light' } as Settings);
    await store.persistTo('/my/vault/.tendr');
    store.set({ ...get(store), theme: 'sepia' } as Settings);
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).toHaveBeenCalledTimes(2);
    expect(get(store).theme).toBe('sepia');
    expect(notify).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('EDGE: a save after settings.json is removed outside the app writes nothing and keeps the runtime settings; the next save recreates it', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, fakeStanding(), vi.fn(), notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    platform.fs.exists.mockResolvedValue(false);
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(get(store).theme).toBe('dark');
    expect(notify).toHaveBeenCalledOnce();
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith(SETTINGS, expect.any(String));
  });

  it('FAILURE: a read error during the save check reports through the save failure, and nothing is written, loaded or notified', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    const error: Error = new Error('EACCES: settings.json');
    const save = fakeStanding();
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, save, report, notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    platform.fs.readTextFile.mockRejectedValueOnce(error);
    await expect(store.persistTo('/my/vault/.tendr')).resolves.toBeUndefined();
    expect(save.fail).toHaveBeenCalledWith(error);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

});

// text the app cannot load is never written over: the keeper forgets it so the save is a conflict,
// and the user hears which file does not parse and that settings are not saved until it does

describe('settings store — a settings.json that does not parse', () => {

  /** the save failure's message for a settings.json the app cannot load */
  const UNPARSED: RegExp = /^\/my\/vault\/\.tendr\/settings\.json does not parse \(.+\); settings are not saved until the file parses$/;

  it('load keeps the runtime settings and reports which file does not parse and that settings are not saved until it does', async () => {
    const platform = fakePlatform('{"theme": "dark",');
    const save = fakeStanding();
    const report: Mock<(title: string, error: unknown) => void> = vi.fn();
    const store = makeStore(platform, save, report);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    expect(get(store).path).toBe('/my/vault');
    expect(get(store).theme).toBeUndefined();
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
    expect(report).not.toHaveBeenCalled();
  });

  it('saves after such a load never write over the file, and each reports through the save failure', async () => {
    const platform = fakePlatform('{"theme": "dark",');
    const save = fakeStanding();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, save, vi.fn(), notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    await store.persistTo('/my/vault/.tendr');
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(save.clear).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(save.fail.mock.calls.map(([error]: [unknown]): string => (error as Error).message))
      .toEqual([expect.stringMatching(UNPARSED), expect.stringMatching(UNPARSED), expect.stringMatching(UNPARSED)]);
  });

  it('EDGE: a file edited outside the app into text that does not parse is a conflict: nothing written, the runtime settings stand, the user is told', async () => {
    const platform = fakePlatform('{"theme":"dark"}');
    const save = fakeStanding();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, save, vi.fn(), notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    store.set({ ...get(store), theme: 'light' } as Settings);
    platform.fs.readTextFile.mockResolvedValue('{"theme": "sepia",');
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(get(store).theme).toBe('light');
    expect(notify).not.toHaveBeenCalled();
    expect(save.fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(UNPARSED) }));
  });

  it('FAILURE: save rejects with the message, so a caller that is not persistTo hears it too', async () => {
    const platform = fakePlatform('{"theme": "dark",');
    const store = makeStore(platform);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    await expect(store.save('/my/vault/.tendr')).rejects.toThrow(UNPARSED);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('once the file parses again, the next save loads it in place of the app\'s settings, and the one after writes', async () => {
    const platform = fakePlatform('{"theme": "dark",');
    const save = fakeStanding();
    const notify: Mock<(title: string, detail: string) => void> = vi.fn();
    const store = makeStore(platform, save, vi.fn(), notify);
    store.set({ path: '/my/vault' } as Settings);
    await store.load('/my/vault/.tendr');
    platform.fs.readTextFile.mockResolvedValue('{"theme":"dark"}');   // the user fixes the file
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(get(store).theme).toBe('dark');
    expect(notify).toHaveBeenCalledOnce();
    expect(save.clear).toHaveBeenCalledTimes(1);
    store.set({ ...get(store), theme: 'light' } as Settings);
    await store.persistTo('/my/vault/.tendr');
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith(SETTINGS, expect.stringContaining('"theme": "light"'));
  });

});

describe('settings store — persistTo (the close path\'s reported write)', () => {

  it('writes to the given config folder, not the open vault\'s', async () => {
    const platform = fakePlatform('');
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/new/vault' } as Settings);
    await store.persistTo('/old/vault/.tendr');
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith('/old/vault/.tendr/settings.json', expect.any(String));
  });

  it('a write that works ends any save failure', async () => {
    const save = fakeStanding();
    const platform = fakePlatform('');
    const store = makeStore(platform, save, vi.fn());
    await store.persistTo('/my/vault/.tendr');
    expect(save.clear).toHaveBeenCalledTimes(1);
    expect(save.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed write reports the original error and never throws', async () => {
    const platform = fakePlatform('');
    const error: Error = new Error('EACCES: settings.json');
    platform.fs.writeTextFile.mockRejectedValueOnce(error);
    const save = fakeStanding();
    const store = makeStore(platform, save, vi.fn());
    await expect(store.persistTo('/my/vault/.tendr')).resolves.toBeUndefined();
    expect(save.fail).toHaveBeenCalledWith(error);
    expect(logged('error')).toEqual([]);
  });

});

describe('settings store — persist (best-effort crash-survival write)', () => {

  it('writes to the open vault\'s .tendr/settings.json', async () => {
    const platform = fakePlatform('');
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await store.persist();
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith('/my/vault/.tendr/settings.json', expect.any(String));
  });

  it('EDGE: no open vault writes nothing', async () => {
    const platform = fakePlatform('');
    const store = makeStore(platform, fakeStanding(), vi.fn());
    store.set({} as Settings);
    await store.persist();
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('a write that works ends any save failure', async () => {
    const save = fakeStanding();
    const platform = fakePlatform('');
    const store = makeStore(platform, save, vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await store.persist();
    expect(save.clear).toHaveBeenCalledTimes(1);
    expect(save.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed write reports the original error and never throws', async () => {
    const platform = fakePlatform('');
    const error: Error = new Error('EACCES: settings.json');
    platform.fs.writeTextFile.mockRejectedValueOnce(error);
    const save = fakeStanding();
    const store = makeStore(platform, save, vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await expect(store.persist()).resolves.toBeUndefined();
    expect(save.fail).toHaveBeenCalledWith(error);
    expect(save.clear).not.toHaveBeenCalled();
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[settings]' }));
  });

  it('EDGE: failing writes report each time, and the next working write ends the failure', async () => {
    const platform = fakePlatform('');
    const error: Error = new Error('EACCES: settings.json');
    platform.fs.writeTextFile.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    const save = fakeStanding();
    const store = makeStore(platform, save, vi.fn());
    store.set({ path: '/my/vault' } as Settings);
    await store.persist();
    await store.persist();
    expect(save.fail).toHaveBeenCalledTimes(2);
    await store.persist();   // works
    expect(save.clear).toHaveBeenCalledTimes(1);
  });

});
