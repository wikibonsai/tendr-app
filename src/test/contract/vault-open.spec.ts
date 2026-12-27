/**
 * vault open: listing, opening or switching to a listed vault creates nothing on disk. A vault
 * whose folder or `.tendr` marker is gone refuses to open with an error naming the path, and the
 * close-path save never writes into it. Only a folder the user picks in the host's dialog is
 * made a vault, by synth's fresh init.
 *
 * The rig is the real app stack the workspace opens a vault through (the vaults store, the open
 * checks, the settings store saving through the state-file keeper and synth's raw write, the
 * session's close-path save, the vault picker's pick) over the harness's in-mem fs. The host's
 * vault registry is the Rust layer, so here it is a list the test sets; its own disk check is
 * pinned by src-tauri/test/commands.rs. Every fs mutation lands in a log, since the mem fs keeps
 * folders implicit and a createDir would leave no file behind
 */
import { describe, it, expect, vi } from 'vitest';
import { readable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend } from '../feat/harness';
import type { MemFs } from '../feat/harness';
import { createVaultsStore, vaultConfigDir, vaultRefusal } from '$lib/gui/state/vaults';
import { createSettingsStore } from '$lib/gui/state/settings';
import { createStateFiles } from '$lib/gui/state/state-files';
import type { StateFiles } from '$lib/gui/state/state-files';
import { createSession } from '$lib/gui/state/session';
import type { Session } from '$lib/gui/state/session';
import { vaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import type { VaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import type { StandingFailure } from '$lib/gui/interact/toast';
import type { CreateDirOptions, PathAdapter, PlatformAdapter, VaultInfo, VaultRegistryAdapter, VaultTarget } from '$lib/system/types';

// rig

type VaultsStore = ReturnType<typeof createVaultsStore>;

/** the host's vault registry as the webview sees it: `listed` is what list answers */
interface Host extends VaultRegistryAdapter {
  listed: VaultInfo[];
  /** the folder the next pick answers, as the host dialog would */
  picks: VaultInfo | null;
}

interface Rig {
  fs: MemFs;
  /** every fs mutation, `<op> <path>`, in order */
  mutations: string[];
  platform: PlatformAdapter;
  host: Host;
  vaults: VaultsStore;
  synth: synthesis.Synth;
  /** the failures the user was told about: `<title>: <message>` */
  told: string[];
  /** the vaults the picker opened */
  opened: string[];
  picker: VaultPickerActions;
}

function vault(path: string, name: string, error: string | null = null): VaultInfo {
  return { path, name, error };
}

function host(listed: VaultInfo[]): Host {
  const h: Host = {
    listed,
    picks: null,
    list: async (): Promise<VaultInfo[]> => [...h.listed],
    pick: async (): Promise<VaultInfo | null> => {
      const picked: VaultInfo | null = h.picks;
      if (picked && !h.listed.some((v: VaultInfo): boolean => v.path === picked.path)) h.listed = [...h.listed, picked];
      return picked;
    },
    pickLocation: async (): Promise<string | null> => null,
    probeInLocation: async (_name: string): Promise<VaultTarget> => ({ exists: false, nonEmpty: false, isVault: false }),
    addInLocation: async (name: string): Promise<VaultInfo> => { throw new Error(`no location picked for ${name}`); },
    remove: async (path: string): Promise<void> => { h.listed = h.listed.filter((v: VaultInfo): boolean => v.path !== path); },
    rename: async (_path: string, _name: string): Promise<void> => {},
  };
  return h;
}

/** log each mutating fs op before it runs */
function logged(fs: MemFs, mutations: string[]): MemFs {
  const createDir: MemFs['createDir'] = fs.createDir;
  const writeTextFile: MemFs['writeTextFile'] = fs.writeTextFile;
  const renameFile: MemFs['renameFile'] = fs.renameFile;
  const removeFile: MemFs['removeFile'] = fs.removeFile;
  fs.createDir = async (p: string, o?: CreateDirOptions): Promise<void> => { mutations.push(`createDir ${p}`); return createDir(p, o); };
  fs.writeTextFile = async (p: string, c: string): Promise<void> => { mutations.push(`writeTextFile ${p}`); return writeTextFile(p, c); };
  fs.renameFile = async (a: string, b: string, o: { replace: boolean }): Promise<void> => { mutations.push(`renameFile ${a} -> ${b}`); return renameFile(a, b, o); };
  fs.removeFile = async (p: string): Promise<void> => { mutations.push(`removeFile ${p}`); return removeFile(p); };
  return fs;
}

function rig(seed: Record<string, string>, listed: VaultInfo[]): Rig {
  const mutations: string[] = [];
  const fs: MemFs = logged(createMemFs(seed), mutations);
  const path: PathAdapter = createMemPath();
  const h: Host = host(listed);
  const platform: PlatformAdapter = { fs, path, vaults: h } as unknown as PlatformAdapter;
  const vaults: VaultsStore = createVaultsStore(h);
  const synth: synthesis.Synth = synthesis.compose({ io: { fs, path }, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => '',
  });
  const told: string[] = [];
  const opened: string[] = [];
  const picker: VaultPickerActions = vaultPickerActions(
    platform,
    synth,
    vaults,
    (p: string): void => { opened.push(p); },
    (title: string, error: unknown): void => { told.push(`${title}: ${twine.errMsg(error)}`); },
  );
  return { fs, mutations, platform, host: h, vaults, synth, told, opened, picker };
}

function standing(): StandingFailure {
  return { fail: vi.fn(), clear: vi.fn() };
}

/**
 * the workspace's open of `path`, as +page.svelte runs it: the host's fresh list, then the
 * vault's `.tendr` folder on disk; the close-path save runs however the open ends, and saves
 * only once the open set the config path. Answers why the open refused, or null
 */
async function openWorkspace(r: Rig, path: string): Promise<string | null> {
  let configPath: string | undefined;
  const files: StateFiles = createStateFiles({
    exists: (p: string): Promise<boolean> => r.fs.exists(p),
    readTextFile: (p: string): Promise<string> => r.fs.readTextFile(p),
  });
  files.setWrite(r.synth.file.write);
  const settings = createSettingsStore(r.platform, standing(), vi.fn(), vi.fn(), files);
  // the open edits no layout and no document: the session gets stores that never change
  const session: Session = createSession({
    getConfigPath: (): string | undefined => configPath,
    multiplex: readable({}),
    settings,
    documents: readable({}),
    loadSettings: async (): Promise<void> => {},
    restoreSubsystems: (): void => {},
    hydrateDocuments: async (): Promise<void> => {},
    loadWorkspace: async (): Promise<void> => {},
    loadActive: (): void => {},
    applyTheme: (): void => {},
    indexVault: (): void => {},
    saveSettings: (cp: string): Promise<void> => settings.persistTo(cp),
    persistDocuments: async (): Promise<void> => {},
    saveWorkspace: async (): Promise<void> => {},
    saveActive: (): void => {},
    onError: (phase: 'load' | 'save', error: unknown): void => { throw new Error(`session ${phase}: ${twine.errMsg(error)}`); },
  });
  try {
    const refusal: string | null = await vaultRefusal(path, r.vaults);
    if (refusal !== null) return refusal;
    configPath = await vaultConfigDir(r.platform, path);
    return null;
  } catch (error: unknown) {
    return twine.errMsg(error);
  } finally {
    await session.save();
  }
}

// ================================================================== opening a listed vault

describe('opening a listed vault creates nothing on disk', () => {

  // success

  it('a listed vault with its folder and marker opens, and its settings save lands in its .tendr folder', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n', '/vaults/a/note.md': '# note\n' }, [vault('/vaults/a', 'a')]);
    expect(await openWorkspace(r, '/vaults/a')).toBeNull();
    expect(r.fs.files.has('/vaults/a/.tendr/settings.json')).toBe(true);
  });

  // edge

  it('a vault whose folder was deleted after the host listed it refuses to open, naming the path, and nothing is created', async () => {
    const r: Rig = rig({ '/vaults/other/note.md': '# note\n' }, [vault('/vaults/gone', 'gone')]);
    const refusal: string | null = await openWorkspace(r, '/vaults/gone');
    expect(refusal).toContain('missing');
    expect(refusal).toContain('/vaults/gone');
    expect(r.mutations).toEqual([]);
    expect([...r.fs.files.keys()]).toEqual(['/vaults/other/note.md']);
  });

  it('a vault whose .tendr folder was deleted after the host listed it refuses to open, naming the path, and gets no new marker', async () => {
    const r: Rig = rig({ '/vaults/kept/note.md': '# note\n' }, [vault('/vaults/kept', 'kept')]);
    const refusal: string | null = await openWorkspace(r, '/vaults/kept');
    expect(refusal).toContain('missing');
    expect(refusal).toContain('/vaults/kept');
    expect(refusal).toContain('.tendr');
    expect(r.mutations).toEqual([]);
    expect([...r.fs.files.keys()]).toEqual(['/vaults/kept/note.md']);
  });

  it('a vault the host lists as missing refuses with the host\'s reason before the disk is touched', async () => {
    const r: Rig = rig({}, [vault('/vaults/gone', 'gone', 'missing: /vaults/gone does not exist')]);
    expect(await openWorkspace(r, '/vaults/gone')).toBe('missing: /vaults/gone does not exist');
    expect(r.mutations).toEqual([]);
  });

  // failure

  it('FAILURE: a vault folder that cannot be checked refuses with the read error and creates nothing', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n' }, [vault('/vaults/a', 'a')]);
    r.fs.failNext('exists', new Error('EACCES: permission denied, /vaults/a'));
    expect(await openWorkspace(r, '/vaults/a')).toContain('EACCES: permission denied, /vaults/a');
    expect(r.mutations).toEqual([]);
  });

  it('FAILURE: an unreadable vault list refuses with the host\'s error and creates nothing', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n' }, [vault('/vaults/a', 'a')]);
    r.host.list = async (): Promise<VaultInfo[]> => { throw new Error('cannot read the vault list /c/.vaults.json: expected value'); };
    expect(await openWorkspace(r, '/vaults/a')).toBe('cannot read the vault list /c/.vaults.json: expected value');
    expect(r.mutations).toEqual([]);
  });

});

// ================================================================== picking a folder in the host dialog

describe('a folder picked in the host dialog is made a vault by synth\'s fresh init', () => {

  // success

  it('a picked folder without a .tendr folder gets the fresh-init marker, then opens', async () => {
    const r: Rig = rig({ '/vaults/plain/note.md': '# note\n' }, []);
    r.host.picks = vault('/vaults/plain', 'plain');
    await r.picker.openPicked();
    expect(r.fs.files.has('/vaults/plain/.tendr/.gitignore')).toBe(true);
    expect(r.opened).toEqual(['/vaults/plain']);
    expect(r.told).toEqual([]);
    expect(await openWorkspace(r, '/vaults/plain')).toBeNull();
  });

  // edge

  it('a picked folder that is already a vault opens as it is, and nothing is written', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n', '/vaults/a/note.md': '# note\n' }, []);
    r.host.picks = vault('/vaults/a', 'a');
    await r.picker.openPicked();
    expect(r.mutations).toEqual([]);
    expect(r.opened).toEqual(['/vaults/a']);
  });

  it('a cancelled pick writes nothing and opens nothing', async () => {
    const r: Rig = rig({ '/vaults/plain/note.md': '# note\n' }, []);
    await r.picker.openPicked();
    expect(r.mutations).toEqual([]);
    expect(r.opened).toEqual([]);
    expect(r.told).toEqual([]);
  });

  // failure

  it('FAILURE: a picked folder whose marker cannot be written tells the user, opens nothing, and leaves the list', async () => {
    const r: Rig = rig({ '/vaults/plain/note.md': '# note\n' }, []);
    r.host.picks = vault('/vaults/plain', 'plain');
    r.fs.failNext('writeTextFile', new Error('EROFS: read-only file system'));
    await r.picker.openPicked();
    expect(r.told).toEqual([expect.stringContaining('Could not add the vault: ')]);
    expect(r.told[0]).toContain('EROFS: read-only file system');
    expect(r.opened).toEqual([]);
    expect(r.host.listed).toEqual([]);
  });

});
