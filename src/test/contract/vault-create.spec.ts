/**
 * vault create: the "Create a new vault" modal names a folder inside a location picked in the
 * host's dialog. The host lists that folder as a vault first, so synth's init writes inside a
 * listed vault, then the init lands the marker (and a starter's files), then the vault opens.
 * A failed init takes a vault this create listed off the list again and rejects with the
 * failure, so the modal shows it. Open existing lists the named folder and opens it as it is.
 *
 * The rig is the real app stack the modal runs through (the vault picker's actions, the vaults
 * store, synth's init over the harness's in-mem fs). The host's vault registry is the Rust
 * layer, so here it is a list the test sets, listing a folder as add_vault_in_location does:
 * the folder is named, never made (src-tauri/test/fs_scope.rs pins that its init lands through
 * the write commands once listed). Every listing and fs mutation lands in one log, so the order
 * list, then write is pinned
 */
import { afterEach, describe, it, expect, vi } from 'vitest';

import * as synthesis from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend } from '../feat/harness';
import type { MemFs } from '../feat/harness';
import { createVaultsStore } from '$lib/gui/state/vaults';
import { vaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import type { VaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import { blankForm, defaultAnswers, validateLocation } from '$lib/gui/components/widget/vault-picker/form';
import type { FormValidation, TargetProbe, VaultPickerForm } from '$lib/gui/components/widget/vault-picker/form';
import type { CreateDirOptions, PathAdapter, PlatformAdapter, VaultInfo, VaultRegistryAdapter, VaultTarget } from '$lib/system/types';

// rig

type VaultsStore = ReturnType<typeof createVaultsStore>;

/** the host's vault registry as the webview sees it: `listed` is what list answers */
interface Host extends VaultRegistryAdapter {
  listed: VaultInfo[];
  /** the location the host's dialog picked for a new vault */
  location: string;
}

interface Rig {
  fs: MemFs;
  /** every listing and fs mutation, `<op> <path>`, in order */
  log: string[];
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

/** the folder `name` inside `location`, as new_vault_path spells it: one plain folder name */
function inLocation(location: string, name: string): string {
  if (name === '' || name.includes('/') || name.startsWith('.')) {
    throw new Error(`a new vault needs a plain folder name, not "${name}"`);
  }
  return `${location}/${name}`;
}

function host(fs: MemFs, log: string[], listed: VaultInfo[], location: string): Host {
  const h: Host = {
    listed,
    location,
    list: async (): Promise<VaultInfo[]> => [...h.listed],
    pick: async (): Promise<VaultInfo | null> => null,
    pickLocation: async (): Promise<string | null> => h.location,
    probeInLocation: async (name: string): Promise<VaultTarget> => {
      const path: string = inLocation(h.location, name);
      const exists: boolean = await fs.exists(path);
      return { exists, nonEmpty: exists, isVault: await fs.exists(`${path}/.tendr`) };
    },
    // the folder is listed as named; a listed path keeps its one entry
    addInLocation: async (name: string): Promise<VaultInfo> => {
      const path: string = inLocation(h.location, name);
      log.push(`list ${path}`);
      const added: VaultInfo = vault(path, name);
      if (!h.listed.some((v: VaultInfo): boolean => v.path === path)) h.listed = [...h.listed, added];
      return added;
    },
    remove: async (path: string): Promise<void> => {
      log.push(`unlist ${path}`);
      h.listed = h.listed.filter((v: VaultInfo): boolean => v.path !== path);
    },
    rename: async (_path: string, _name: string): Promise<void> => {},
  };
  return h;
}

/** log each mutating fs op before it runs */
function logged(fs: MemFs, log: string[]): MemFs {
  const createDir: MemFs['createDir'] = fs.createDir;
  const writeTextFile: MemFs['writeTextFile'] = fs.writeTextFile;
  const writeBinaryFile: MemFs['writeBinaryFile'] = fs.writeBinaryFile;
  const renameFile: MemFs['renameFile'] = fs.renameFile;
  const removeFile: MemFs['removeFile'] = fs.removeFile;
  fs.createDir = async (p: string, o?: CreateDirOptions): Promise<void> => { log.push(`createDir ${p}`); return createDir(p, o); };
  fs.writeTextFile = async (p: string, c: string): Promise<void> => { log.push(`writeTextFile ${p}`); return writeTextFile(p, c); };
  fs.writeBinaryFile = async (p: string, c: Uint8Array): Promise<void> => { log.push(`writeBinaryFile ${p}`); return writeBinaryFile(p, c); };
  fs.renameFile = async (a: string, b: string, o: { replace: boolean }): Promise<void> => { log.push(`renameFile ${a} -> ${b}`); return renameFile(a, b, o); };
  fs.removeFile = async (p: string): Promise<void> => { log.push(`removeFile ${p}`); return removeFile(p); };
  return fs;
}

function rig(seed: Record<string, string>, listed: VaultInfo[], location: string = '/vaults'): Rig {
  const log: string[] = [];
  const fs: MemFs = logged(createMemFs(seed), log);
  const path: PathAdapter = createMemPath();
  const h: Host = host(fs, log, listed, location);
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
  return { fs, log, host: h, vaults, synth, told, opened, picker };
}

/** the files under `vaultPath`, relative and sorted */
function under(fs: MemFs, vaultPath: string): string[] {
  const paths: string[] = [...fs.files.keys()];
  return paths.filter((p: string): boolean => p.startsWith(`${vaultPath}/`))
              .map((p: string): string => p.slice(vaultPath.length + 1))
              .sort();
}

/** the modal's form with `name` typed into the picked location */
function form(location: string, name: string): VaultPickerForm {
  return { ...blankForm(), parentDir: location, name };
}

afterEach(() => { vi.unstubAllGlobals(); });

// ================================================================== a fresh init

describe('a fresh init lists the new vault first, then writes its marker, then opens it', () => {

  // happy path

  it('happy path: the new vault is listed inside the picked location, gets its marker, and opens', async () => {
    const r: Rig = rig({}, []);
    await r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault');
    expect(r.host.listed).toEqual([vault('/vaults/fresh-vault', 'fresh-vault')]);
    expect(under(r.fs, '/vaults/fresh-vault')).toEqual(['.tendr/.gitignore']);
    expect(r.opened).toEqual(['/vaults/fresh-vault']);
    expect(r.told).toEqual([]);
  });

  it('happy path: the host lists the vault before the first write lands', async () => {
    const r: Rig = rig({}, []);
    await r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault');
    expect(r.log[0]).toBe('list /vaults/fresh-vault');
    expect(r.log.slice(1)).toEqual([
      'createDir /vaults/fresh-vault/.tendr',
      expect.stringMatching(/^writeTextFile \/vaults\/fresh-vault\/\.tendr\/\.\.gitignore\..*\.tmp$/),
      expect.stringMatching(/^renameFile \/vaults\/fresh-vault\/\.tendr\/\.\.gitignore\..*\.tmp -> \/vaults\/fresh-vault\/\.tendr\/\.gitignore$/),
    ]);
  });

  it('happy path: a vault listed beside others keeps them listed', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n' }, [vault('/vaults/a', 'a')]);
    await r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault');
    expect(r.host.listed).toEqual([vault('/vaults/a', 'a'), vault('/vaults/fresh-vault', 'fresh-vault')]);
    expect(r.opened).toEqual(['/vaults/fresh-vault']);
  });

  // edge case

  it('edge case: a vault named with spaces and non ASCII letters is listed and made under that name', async () => {
    const r: Rig = rig({}, []);
    await r.picker.oninitfresh(defaultAnswers(), '/vaults/mes notes été');
    expect(r.host.listed).toEqual([vault('/vaults/mes notes été', 'mes notes été')]);
    expect(under(r.fs, '/vaults/mes notes été')).toEqual(['.tendr/.gitignore']);
    expect(r.opened).toEqual(['/vaults/mes notes été']);
  });

  it('edge case: a folder that already holds notes gets the marker beside them, and the notes stay', async () => {
    const r: Rig = rig({ '/vaults/notes/a.md': '# a\n' }, []);
    await r.picker.oninitfresh(defaultAnswers(), '/vaults/notes');
    expect(under(r.fs, '/vaults/notes')).toEqual(['.tendr/.gitignore', 'a.md']);
    expect(r.fs.files.get('/vaults/notes/a.md')).toBe('# a\n');
    expect(r.opened).toEqual(['/vaults/notes']);
  });

  it('edge case: a vault the host already listed stays listed when its init fails', async () => {
    const r: Rig = rig({}, [vault('/vaults/fresh-vault', 'fresh-vault', 'missing: /vaults/fresh-vault does not exist')]);
    r.fs.failNext('writeTextFile', new Error('EROFS: read-only file system'));
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault')).rejects.toThrow('EROFS: read-only file system');
    expect(r.host.listed.map((v: VaultInfo): string => v.path)).toEqual(['/vaults/fresh-vault']);
    expect(r.log).not.toContain('unlist /vaults/fresh-vault');
  });

  // warning

  it('warning: a target the host cannot probe reads as a non-empty folder with the probe error, so the modal asks to confirm', async () => {
    const r: Rig = rig({}, []);
    r.host.probeInLocation = async (_name: string): Promise<VaultTarget> => { throw new Error('EACCES: permission denied, /vaults/fresh-vault'); };
    const probe: TargetProbe = await r.picker.probeTarget('/vaults/fresh-vault');
    expect(probe).toEqual({ exists: true, nonEmpty: true, isVault: false, error: 'EACCES: permission denied, /vaults/fresh-vault' });
    const validation: FormValidation = validateLocation(form('/vaults', 'fresh-vault'), probe);
    expect(validation.ok).toBe(false);
    expect(validation.reason).toContain('EACCES: permission denied, /vaults/fresh-vault');
    expect(validation.reason).toContain('confirm');
    expect(r.told).toEqual([]);
  });

  // error

  it('error: a write the host refuses rejects with the refusal, and the vault this create listed is unlisted again', async () => {
    const r: Rig = rig({}, []);
    r.fs.failNext('createDir', new Error('cannot make the folder /vaults/fresh-vault/.tendr: "/vaults/fresh-vault/.tendr" leads outside every listed vault'));
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault'))
      .rejects.toThrow('"/vaults/fresh-vault/.tendr" leads outside every listed vault');
    expect(r.host.listed).toEqual([]);
    expect(r.log).toEqual(['list /vaults/fresh-vault', 'createDir /vaults/fresh-vault/.tendr', 'unlist /vaults/fresh-vault']);
    expect(r.opened).toEqual([]);
    expect(under(r.fs, '/vaults/fresh-vault')).toEqual([]);
  });

  it('error: a target that is already a vault refuses the init, and the folder is unlisted again', async () => {
    const r: Rig = rig({ '/vaults/taken/.tendr/.gitignore': '*\n', '/vaults/taken/a.md': '# a\n' }, []);
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/taken')).rejects.toThrow('init: /vaults/taken is already a vault');
    expect(r.host.listed).toEqual([]);
    expect(under(r.fs, '/vaults/taken')).toEqual(['.tendr/.gitignore', 'a.md']);
    expect(r.opened).toEqual([]);
  });

  it('error: a name the host refuses rejects with its reason, and nothing is written', async () => {
    const r: Rig = rig({}, []);
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/.hidden')).rejects.toThrow('a new vault needs a plain folder name, not ".hidden"');
    expect(r.host.listed).toEqual([]);
    expect(r.log).toEqual([]);
    expect(r.opened).toEqual([]);
  });

  it('error: no picked location rejects with the host\'s reason, and nothing is written', async () => {
    const r: Rig = rig({}, []);
    r.host.addInLocation = async (_name: string): Promise<VaultInfo> => { throw new Error('pick a location for the new vault first'); };
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault')).rejects.toThrow('pick a location for the new vault first');
    expect(r.log).toEqual([]);
    expect(r.opened).toEqual([]);
  });

  it('error: a failed init whose unlisting also fails tells the user about the stale entry and still rejects with the init failure', async () => {
    const r: Rig = rig({}, []);
    r.fs.failNext('writeTextFile', new Error('EROFS: read-only file system'));
    r.host.remove = async (_path: string): Promise<void> => { throw new Error('cannot save the vault list /c/.vaults.json: EACCES'); };
    await expect(r.picker.oninitfresh(defaultAnswers(), '/vaults/fresh-vault')).rejects.toThrow('EROFS: read-only file system');
    expect(r.told).toEqual(['Could not remove "fresh-vault" from the vault list: cannot save the vault list /c/.vaults.json: EACCES']);
    expect(r.host.listed).toEqual([vault('/vaults/fresh-vault', 'fresh-vault')]);
    expect(r.opened).toEqual([]);
  });

});

// ================================================================== a starter init

describe('a starter init lists the new vault first, then writes the starter\'s files, then opens it', () => {

  // happy path

  it('happy path: with the starter registry unreachable, the bundled minima starter lands its files, and the vault opens', async () => {
    vi.stubGlobal('fetch', vi.fn(async (): Promise<never> => { throw new Error('offline'); }));
    const r: Rig = rig({}, []);
    const list: synthesis.StarterList = await r.picker.loadStarters();
    expect(list.live).toBe(false);
    expect(list.reason).toBe('offline');
    expect(list.starters.map((s: synthesis.StarterEntry): string => s.name)).toContain('minima');
    await r.picker.oninitstarter('minima', '/vaults/fresh-vault');
    expect(r.host.listed).toEqual([vault('/vaults/fresh-vault', 'fresh-vault')]);
    expect(under(r.fs, '/vaults/fresh-vault')).toContain('.tendr/.gitignore');
    expect(under(r.fs, '/vaults/fresh-vault')).toContain('config.toml');
    expect(under(r.fs, '/vaults/fresh-vault')).toContain('tree/index/i.root.md');
    expect(r.log[0]).toBe('list /vaults/fresh-vault');
    expect(r.opened).toEqual(['/vaults/fresh-vault']);
    expect(r.told).toEqual([]);
  });

  // error

  it('error: a starter file the host refuses rejects with the refusal, unlists the vault, and opens nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (): Promise<never> => { throw new Error('offline'); }));
    const r: Rig = rig({}, []);
    await r.picker.loadStarters();
    r.fs.failNext('writeTextFile', new Error('cannot write /vaults/fresh-vault/.tendr/.gitignore: EROFS'));
    await expect(r.picker.oninitstarter('minima', '/vaults/fresh-vault')).rejects.toThrow('EROFS');
    expect(r.host.listed).toEqual([]);
    expect(r.opened).toEqual([]);
  });

});

// ================================================================== open existing

describe('open existing lists the named folder in the picked location and opens it as it is', () => {

  // happy path

  it('happy path: a vault in the picked location is listed and opened, and nothing is written', async () => {
    const r: Rig = rig({ '/vaults/a/.tendr/.gitignore': '*\n', '/vaults/a/note.md': '# note\n' }, []);
    await r.picker.onopenexisting('/vaults/a');
    expect(r.host.listed).toEqual([vault('/vaults/a', 'a')]);
    expect(r.log).toEqual(['list /vaults/a']);
    expect(r.opened).toEqual(['/vaults/a']);
    expect(r.told).toEqual([]);
  });

  // error

  it('error: a folder the host refuses to list tells the user and opens nothing', async () => {
    const r: Rig = rig({}, []);
    await r.picker.onopenexisting('/vaults/.ssh');
    expect(r.told).toEqual(['Could not add the vault: a new vault needs a plain folder name, not ".ssh"']);
    expect(r.host.listed).toEqual([]);
    expect(r.opened).toEqual([]);
  });

});
