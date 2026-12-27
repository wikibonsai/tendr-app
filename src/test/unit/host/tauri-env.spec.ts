/**
 * the Tauri fs adapter against the synth-core port CONTRACT (ports.FsAdapter):
 * readDir takes `{ recursive }`, and a recursive listing surfaces every nested
 * entry FLAT (full-path elements, no nesting) — synth-core's media scan consumes
 * exactly this (caudex-index calls readDir(root, { recursive: true }) and filters
 * for embeddable files).
 *
 * A recursive listing routes through the one-IPC Rust list_dir_entries walk. The
 * shallow plugin listing would keep nested media from the scan, so an embed like
 * ![[img.png]] for assets/img.png would mint a zombie instead of resolving
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { trug } from '@wikibonsai/synth-core';

import type { FileEntry, VaultScan } from '$lib/system/types';

/** per-dir shallow listings, plugin-shaped ({ name, isDirectory, isSymlink }) */
const DIRS: Record<string, { name: string; isDirectory: boolean; isSymlink: boolean }[]> = {
  '/vault': [
    { name: 'assets', isDirectory: true, isSymlink: false },
    { name: 'note.md', isDirectory: false, isSymlink: false },
  ],
  '/vault/assets': [
    { name: 'img.png', isDirectory: false, isSymlink: false },
  ],
  '/linked': [
    { name: 'note.md', isDirectory: false, isSymlink: false },
    { name: 'alias.md', isDirectory: false, isSymlink: true },
  ],
};

interface RustDirEntry { path: string; name: string; is_folder: boolean }
interface RustDirScan { entries: RustDirEntry[]; skipped_symlinks: number }

/** the Rust walker's flat answer for the same tree ({ entries, skipped_symlinks } over IPC) */
const FLAT_WALK: RustDirScan = {
  entries: [
    { path: '/vault/assets', name: 'assets', is_folder: true },
    { path: '/vault/assets/img.png', name: 'img.png', is_folder: false },
    { path: '/vault/note.md', name: 'note.md', is_folder: false },
  ],
  skipped_symlinks: 0,
};

interface RustVaultLevel { files: Record<string, number>; folders: string[]; skipped_symlinks: number }

/** the Rust vault walk's answer per folder: its files with their mtimes, and its subfolders */
const LEVELS: Record<string, RustVaultLevel> = {
  '/vault': { files: { '/vault/note.md': 1, '/vault/img.png': 2 }, folders: ['/vault/drafts', '/vault/sub'], skipped_symlinks: 1 },
  '/vault/drafts': { files: { '/vault/drafts/d.md': 3 }, folders: [], skipped_symlinks: 0 },
  '/vault/sub': { files: { '/vault/sub/s.md': 4, '/vault/sub/s.draft.md': 5 }, folders: [], skipped_symlinks: 1 },
  // the walk lists dot names and node_modules like any other entry: the scope judges them
  '/dotted': { files: { '/dotted/note.md': 1, '/dotted/.env': 2 }, folders: ['/dotted/.git', '/dotted/node_modules', '/dotted/notes'], skipped_symlinks: 0 },
  '/dotted/.git': { files: { '/dotted/.git/config': 3 }, folders: [], skipped_symlinks: 0 },
  '/dotted/node_modules': { files: { '/dotted/node_modules/pkg.md': 4 }, folders: [], skipped_symlinks: 0 },
  '/dotted/notes': { files: { '/dotted/notes/a.md': 5 }, folders: [], skipped_symlinks: 0 },
};

/** list_vault_level over LEVELS: one depth, the listed folders merged */
function vaultLevel(folders: string[]): RustVaultLevel {
  const out: RustVaultLevel = { files: {}, folders: [], skipped_symlinks: 0 };
  for (const folder of folders) {
    const level: RustVaultLevel = LEVELS[folder];
    Object.assign(out.files, level.files);
    out.folders.push(...level.folders);
    out.skipped_symlinks += level.skipped_symlinks;
  }
  return out;
}

/** read_vault_texts: each path's text names the path */
function vaultTexts(paths: string[]): Record<string, string> {
  return Object.fromEntries(paths.map((path: string): [string, string] => [path, `text of ${path}`]));
}

vi.mock('@tauri-apps/plugin-fs', () => ({
  readDir: vi.fn(async (path: string) => DIRS[path] ?? []),
  mkdir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  exists: vi.fn(),
}));
vi.mock('@tauri-apps/api/path', () => ({
  dirname: vi.fn(),
  basename: vi.fn(),
  join: vi.fn(async (...parts: string[]) => parts.filter(Boolean).join('/')),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn(), open: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'list_dir_entries') return FLAT_WALK;
    if (cmd === 'list_vault_level') return vaultLevel(args?.folders as string[]);
    if (cmd === 'read_vault_texts') return vaultTexts(args?.paths as string[]);
    throw new Error(`unmocked invoke: ${cmd}`);
  }),
}));
vi.mock('$lib/watch/tauri-watch', () => ({ tauriWatch: undefined }));

import { tauriPlatform } from '$lib/host/tauri-env';
import { setLogLevel } from '$lib/system/logger';
import { logged } from '../fixtures/logged';

describe('host/tauri-env fs.trashFile', () => {

  it('asks the shell to trash the path', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.trashFile?.('/vault/box');
    expect(core.invoke).toHaveBeenCalledWith('trash_path', { path: '/vault/box' });
  });

  it('rejects when the trash fails', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('no trash on this volume');
    await expect(tauriPlatform.fs.trashFile?.('/vault/box')).rejects.toBe('no trash on this volume');
  });

});

// a delete and a move reach everything inside a folder, so both ride the guarded Rust
// commands (src-tauri/src/fs_ops/); plugin-fs is granted neither
describe('host/tauri-env fs.removeFile and fs.removeDir (the Rust remove_path)', () => {

  beforeEach(async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockClear();
    vi.mocked(pluginFs.remove).mockClear();
  });

  it('happy path: removeFile asks rust to delete the one path', async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.removeFile('/vault/a.md');
    expect(core.invoke).toHaveBeenCalledWith('remove_path', { path: '/vault/a.md', recursive: false });
    expect(pluginFs.remove).not.toHaveBeenCalled();
  });

  it('happy path: a recursive removeDir asks rust to delete the folder and everything inside it', async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.removeDir('/vault/box', { recursive: true });
    expect(core.invoke).toHaveBeenCalledWith('remove_path', { path: '/vault/box', recursive: true });
    expect(pluginFs.remove).not.toHaveBeenCalled();
  });

  it('edge case: removeDir without recursive asks rust to delete only the empty folder', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.removeDir('/vault/box');
    expect(core.invoke).toHaveBeenCalledWith('remove_path', { path: '/vault/box', recursive: false });
  });

  it('error: a refused removeFile rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('"/c/.vaults.json" is the vault list, which no command touches');
    await expect(tauriPlatform.fs.removeFile('/c/.vaults.json'))
      .rejects.toBe('"/c/.vaults.json" is the vault list, which no command touches');
  });

  it('error: a refused removeDir rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('"/c" holds the vault list, which no command touches');
    await expect(tauriPlatform.fs.removeDir('/c', { recursive: true }))
      .rejects.toBe('"/c" holds the vault list, which no command touches');
  });

});

describe('host/tauri-env fs.renameFile (the Rust rename_path)', () => {

  beforeEach(async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockClear();
    vi.mocked(pluginFs.rename).mockClear();
  });

  it('happy path: renameFile asks rust to move the path', async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.renameFile('/vault/box', '/vault/crate', { replace: false });
    expect(core.invoke).toHaveBeenCalledWith('rename_path', { from: '/vault/box', to: '/vault/crate', replace: false });
    expect(pluginFs.rename).not.toHaveBeenCalled();
  });

  it('happy path: a renameFile that replaces asks rust to replace', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.renameFile('/vault/.a.md.tmp', '/vault/a.md', { replace: true });
    expect(core.invoke).toHaveBeenCalledWith('rename_path', { from: '/vault/.a.md.tmp', to: '/vault/a.md', replace: true });
  });

  it('error: a refused renameFile rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('"/vault/out/a.md" leads outside every listed vault');
    await expect(tauriPlatform.fs.renameFile('/vault/a.md', '/vault/out/a.md', { replace: false }))
      .rejects.toBe('"/vault/out/a.md" leads outside every listed vault');
  });

});

describe('host/tauri-env fs.writeBinaryFile (the Rust write_binary_path)', () => {

  beforeEach(async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockClear();
    vi.mocked(pluginFs.writeFile).mockClear();
  });

  it('happy path: writeBinaryFile asks rust with the bytes as the body and the path in a header', async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    const bytes: Uint8Array = new Uint8Array([0, 159, 146, 150]);
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.writeBinaryFile('/vault/Ünïcode folder/pïc.png', bytes);
    expect(core.invoke).toHaveBeenCalledWith('write_binary_path', bytes, { headers: { path: '%2Fvault%2F%C3%9Cn%C3%AFcode%20folder%2Fp%C3%AFc.png' } });
    expect(pluginFs.writeFile).not.toHaveBeenCalled();
  });

  it('error: a refused writeBinaryFile rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('cannot write /c/.vaults.json: it is the vault list, which no command touches');
    await expect(tauriPlatform.fs.writeBinaryFile('/c/.vaults.json', new Uint8Array([1])))
      .rejects.toBe('cannot write /c/.vaults.json: it is the vault list, which no command touches');
  });

});

describe('host/tauri-env fs.createDir (the Rust create_dir_path) and fs.exists (plugin-fs)', () => {

  it('happy path: createDir asks rust to make the folder, recursive as asked', async () => {
    const core = await import('@tauri-apps/api/core');
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.createDir('/vault/a/b', { recursive: true });
    expect(core.invoke).toHaveBeenCalledWith('create_dir_path', { path: '/vault/a/b', recursive: true });
    expect(pluginFs.mkdir).not.toHaveBeenCalled();
  });

  it('edge case: createDir with no options asks rust for one folder', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    await tauriPlatform.fs.createDir('/vault/a');
    expect(core.invoke).toHaveBeenCalledWith('create_dir_path', { path: '/vault/a', recursive: false });
  });

  it('error: a refused createDir rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('"/c/.vaults.json.next" is the vault list, which no command touches');
    await expect(tauriPlatform.fs.createDir('/c/.vaults.json.next'))
      .rejects.toBe('"/c/.vaults.json.next" is the vault list, which no command touches');
  });

  it('happy path: exists answers what plugin-fs answers', async () => {
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(pluginFs.exists).mockResolvedValueOnce(true);
    expect(await tauriPlatform.fs.exists('/vault/a.md')).toBe(true);
    expect(pluginFs.exists).toHaveBeenCalledWith('/vault/a.md');
  });

  it('error: a refused exists rejects with plugin-fs\'s message', async () => {
    const pluginFs = await import('@tauri-apps/plugin-fs');
    vi.mocked(pluginFs.exists).mockRejectedValueOnce('forbidden path: /Users/u/.ssh');
    await expect(tauriPlatform.fs.exists('/Users/u/.ssh')).rejects.toBe('forbidden path: /Users/u/.ssh');
  });

});

describe('host/tauri-env vaults (the Rust vault registry)', () => {

  const LISTED: { path: string; name: string; error: string | null }[] = [
    { path: '/g/a', name: 'a', error: null },
    { path: '/g/b', name: 'b', error: 'could not grant: scope refused' },
  ];

  it('list asks rust for the listed vaults', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(LISTED);
    expect(await tauriPlatform.vaults.list()).toEqual(LISTED);
    expect(core.invoke).toHaveBeenCalledWith('list_vaults');
  });

  it('pick asks rust to open the folder dialog and add the pick', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(LISTED[0]);
    expect(await tauriPlatform.vaults.pick()).toEqual(LISTED[0]);
    expect(core.invoke).toHaveBeenCalledWith('pick_vault');
  });

  it('pickLocation asks rust to open the folder dialog for a new vault\'s location', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(null);
    expect(await tauriPlatform.vaults.pickLocation()).toBeNull();
    expect(core.invoke).toHaveBeenCalledWith('pick_vault_location');
  });

  it('addInLocation names only the new folder, never a path', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(LISTED[0]);
    expect(await tauriPlatform.vaults.addInLocation('a')).toEqual(LISTED[0]);
    expect(core.invoke).toHaveBeenCalledWith('add_vault_in_location', { name: 'a' });
  });

  it('probeInLocation asks rust about the named folder inside the picked location', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce({ exists: true, non_empty: true, is_vault: false });
    expect(await tauriPlatform.vaults.probeInLocation('a')).toEqual({ exists: true, nonEmpty: true, isVault: false });
    expect(core.invoke).toHaveBeenCalledWith('probe_vault_in_location', { name: 'a' });
  });

  it('FAILURE: a probe rust cannot answer rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('pick a location for the new vault first');
    await expect(tauriPlatform.vaults.probeInLocation('a')).rejects.toBe('pick a location for the new vault first');
  });

  it('remove and rename name the listed vault by its path', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
    await tauriPlatform.vaults.remove('/g/a');
    await tauriPlatform.vaults.rename('/g/b', 'Beta');
    expect(core.invoke).toHaveBeenCalledWith('remove_vault', { path: '/g/a' });
    expect(core.invoke).toHaveBeenCalledWith('rename_vault', { path: '/g/b', name: 'Beta' });
  });

  it('FAILURE: a registry error rejects with rust\'s message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    await expect(tauriPlatform.vaults.list()).rejects.toBe('cannot read the vault list /c/.vaults.json: expected value');
  });

  it('the webview has no folder dialog of its own', () => {
    // a folder picked through the dialog plugin's own command would land in the fs scope
    expect(Object.keys(tauriPlatform.dialog).sort()).toEqual(['confirm', 'save']);
  });

});

describe('host/tauri-env fs.readDir (the synth-core FsAdapter port)', () => {

  it('shallow: lists the immediate entries with absolute paths', async () => {
    const entries: FileEntry[] = await tauriPlatform.fs.readDir('/vault');
    expect(entries.map((e) => e.path).sort()).toEqual(['/vault/assets', '/vault/note.md']);
    expect(entries.find((e) => e.name === 'assets')?.isFolder).toBe(true);
  });

  it('recursive: surfaces files in SUBDIRECTORIES, flat (the media-scan contract)', async () => {
    const entries: FileEntry[] = await tauriPlatform.fs.readDir('/vault', { recursive: true });
    const files: string[] = entries.filter((e) => !e.isFolder).map((e) => e.path);
    expect(files).toContain('/vault/note.md');
    // the media bug this pins: assets/img.png must be reachable from the recursive
    // listing, else ![[img.png]] embeds mint zombies for every nested media file
    expect(files).toContain('/vault/assets/img.png');
  });

  it('listDirEntries rides the same one-IPC walk', async () => {
    const entries: FileEntry[] = await tauriPlatform.fs.listDirEntries('/vault');
    expect(entries.map((e) => e.path)).toContain('/vault/assets/img.png');
  });

});

// the vault walk: Rust lists one folder depth per call, and the adapter judges every
// entry against the `[vault]` scope before it asks for the next depth or a text
describe('host/tauri-env fs.scan (the synth-core FsAdapter port)', () => {

  const NO_SCOPE = { include: [], exclude: [] };

  const levelCalls = async (): Promise<string[][]> => {
    const core = await import('@tauri-apps/api/core');
    return vi.mocked(core.invoke).mock.calls.filter(([cmd]) => cmd === 'list_vault_level')
                                            .map(([, args]) => (args as { folders: string[] }).folders);
  };

  const readCalls = async (): Promise<string[][]> => {
    const core = await import('@tauri-apps/api/core');
    return vi.mocked(core.invoke).mock.calls.filter(([cmd]) => cmd === 'read_vault_texts')
                                            .map(([, args]) => (args as { paths: string[] }).paths);
  };

  beforeEach(async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockClear();
  });

  it('the mtime of every file, and the text of each file with a read extension', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: NO_SCOPE });
    expect(scan.mtimes).toEqual({
      '/vault/note.md': 1,
      '/vault/img.png': 2,
      '/vault/drafts/d.md': 3,
      '/vault/sub/s.md': 4,
      '/vault/sub/s.draft.md': 5,
    });
    expect(Object.keys(scan.texts).sort()).toEqual([
      '/vault/drafts/d.md',
      '/vault/note.md',
      '/vault/sub/s.draft.md',
      '/vault/sub/s.md',
    ]);
    expect(scan.texts['/vault/note.md']).toBe('text of /vault/note.md');
  });

  it('one call per depth, then one call for the texts', async () => {
    await tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: NO_SCOPE });
    expect(await levelCalls()).toEqual([['/vault'], ['/vault/drafts', '/vault/sub']]);
    expect(await readCalls()).toHaveLength(1);
  });

  it('never enters a folder the scope excludes', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: { include: [], exclude: ['drafts'] } });
    expect(await levelCalls()).toEqual([['/vault'], ['/vault/sub']]);
    expect(scan.mtimes['/vault/drafts/d.md']).toBeUndefined();
  });

  it('the default excludes keep the walk out of dot folders and node_modules, and drop dot files', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/dotted', { read: ['.md'], scope: { include: [], exclude: trug.DEFAULT_VAULT.exclude! } });
    expect(await levelCalls()).toEqual([['/dotted'], ['/dotted/notes']]);
    expect(scan.mtimes).toEqual({ '/dotted/note.md': 1, '/dotted/notes/a.md': 5 });
  });

  it('EDGE: a scope without those excludes walks into dot folders and node_modules', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/dotted', { read: ['.md'], scope: NO_SCOPE });
    expect(await levelCalls()).toEqual([['/dotted'], ['/dotted/.git', '/dotted/node_modules', '/dotted/notes']]);
    expect(Object.keys(scan.mtimes).sort()).toEqual([
      '/dotted/.env',
      '/dotted/.git/config',
      '/dotted/node_modules/pkg.md',
      '/dotted/note.md',
      '/dotted/notes/a.md',
    ]);
  });

  it('neither lists nor reads a file the scope excludes', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: { include: [], exclude: ['**/*.draft.md'] } });
    expect(scan.mtimes['/vault/sub/s.draft.md']).toBeUndefined();
    expect((await readCalls()).flat()).not.toContain('/vault/sub/s.draft.md');
  });

  it('EDGE: a read extension matches in any case', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/vault', { read: ['.PNG'], scope: NO_SCOPE });
    expect(Object.keys(scan.texts)).toEqual(['/vault/img.png']);
  });

  it('EDGE: with no file to read, no read call', async () => {
    const scan: VaultScan = await tauriPlatform.fs.scan('/vault', { read: [], scope: NO_SCOPE });
    expect(scan.texts).toEqual({});
    expect(Object.keys(scan.mtimes)).toHaveLength(5);
    expect(await readCalls()).toEqual([]);
  });

  it('FAILURE: an unreadable root rejects with the original message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('cannot read vault root /vault: denied');
    await expect(tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: NO_SCOPE }))
      .rejects.toBe('cannot read vault root /vault: denied');
  });

  it('FAILURE: a refused text read rejects with the original message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke)
      .mockResolvedValueOnce(vaultLevel(['/vault']))
      .mockResolvedValueOnce(vaultLevel(['/vault/drafts', '/vault/sub']))
      .mockRejectedValueOnce('cannot read /x.md: not under the vault root /vault');
    await expect(tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: NO_SCOPE }))
      .rejects.toBe('cannot read /x.md: not under the vault root /vault');
  });

});

// symlinks are not supported yet: the Rust walks and the shallow listing skip every
// link, and a scan that skipped any logs one debug line saying how many
describe('host/tauri: skipped symlinks log once per scan, on debug', () => {

  const skipLines = (): unknown[] => logged('debug')
    .filter((e) => e.tag === '[host]')
    .map((e) => e.args[0]);

  beforeEach(() => setLogLevel('debug'));
  afterEach(() => setLogLevel('info'));

  it('recursive readDir logs the walk\'s count, naming the folder', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockResolvedValueOnce({ ...FLAT_WALK, skipped_symlinks: 2 });
    const entries: FileEntry[] = await tauriPlatform.fs.readDir('/vault', { recursive: true });
    expect(entries).toHaveLength(3);
    expect(skipLines()).toEqual(['skipped 2 symlinks (not supported yet) under /vault']);
  });

  it('scan logs the total over every depth, once, naming the root', async () => {
    await tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: { include: [], exclude: [] } });
    expect(skipLines()).toEqual(['skipped 2 symlinks (not supported yet) under /vault']);
  });

  it('shallow readDir skips a link and logs it', async () => {
    const entries: FileEntry[] = await tauriPlatform.fs.readDir('/linked');
    expect(entries.map((e) => e.name)).toEqual(['note.md']);
    expect(skipLines()).toEqual(['skipped 1 symlink (not supported yet) under /linked']);
  });

  it('EDGE: a scan with no links logs nothing', async () => {
    await tauriPlatform.fs.readDir('/vault');
    await tauriPlatform.fs.readDir('/vault', { recursive: true });
    expect(skipLines()).toEqual([]);
  });

  it('EDGE: above debug, a skip is not logged', async () => {
    setLogLevel('info');
    await tauriPlatform.fs.readDir('/linked');
    expect(skipLines()).toEqual([]);
  });

  it('FAILURE: a failed walk rejects with its original message', async () => {
    const core = await import('@tauri-apps/api/core');
    vi.mocked(core.invoke).mockRejectedValueOnce('cannot read vault root /vault: denied');
    await expect(tauriPlatform.fs.scan('/vault', { read: ['.md'], scope: { include: [], exclude: [] } }))
      .rejects.toBe('cannot read vault root /vault: denied');
    expect(skipLines()).toEqual([]);
  });

});
