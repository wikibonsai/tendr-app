/**
 * the platform adapter over Tauri v2
 */

import {
  readDir as fsReadDir,
  readTextFile as fsReadTextFile,
  exists as fsExists,
} from '@tauri-apps/plugin-fs';
import {
  dirname as pathDirname,
  basename as pathBasename,
  join as pathJoin,
} from '@tauri-apps/api/path';
import {
  confirm as dialogConfirm,
  save as dialogSave,
} from '@tauri-apps/plugin-dialog';
import { openUrl as openerUrl, revealItemInDir as openerReveal } from '@tauri-apps/plugin-opener';
import { invoke as tauriInvoke } from '@tauri-apps/api/core';

import { twine } from '@wikibonsai/synth-core';
import * as trug from '@wikibonsai/trug-config';

import { counted, countedInvoke } from '$lib/host/ipc-count';
import type { InvokeFn } from '$lib/host/ipc-count';
import { tauriWindow } from '$lib/host/tauri-window';
import { tauriWatch } from '$lib/watch/tauri-watch';
import { log } from '$lib/system/logger';
import type {
  PlatformAdapter,
  DialogAdapter,
  ShellAdapter,
  ExternalLinkPolicy,
  ConfirmOptions,
  SaveDialogOptions,
  VaultInfo,
  VaultRegistryAdapter,
  VaultTarget,
  FsAdapter,
  PathAdapter,
  FileStat,
  FileEntry,
  ReadDirOptions,
  CreateDirOptions,
  RemoveDirOptions,
  WriteOpts,
  ScanOpts,
  VaultScan,
} from '$lib/system/types';

// every Tauri binding counts its calls by name (ipc-count.ts); the adapter calls only these
const invoke: InvokeFn = countedInvoke(tauriInvoke);
const tauriReadDir: typeof fsReadDir = counted('readDir', fsReadDir);
const tauriReadTextFile: typeof fsReadTextFile = counted('readTextFile', fsReadTextFile);
const tauriExists: typeof fsExists = counted('exists', fsExists);
const tauriDirname: typeof pathDirname = counted('dirname', pathDirname);
const tauriBasename: typeof pathBasename = counted('basename', pathBasename);
const tauriJoin: typeof pathJoin = counted('join', pathJoin);
const tauriConfirm: typeof dialogConfirm = counted('confirm', dialogConfirm);
const tauriSave: typeof dialogSave = counted('save', dialogSave);
const tauriOpenUrl: typeof openerUrl = counted('openUrl', openerUrl);
const tauriRevealItemInDir: typeof openerReveal = counted('revealItemInDir', openerReveal);

/** the Rust file_stat answer over IPC */
interface RustFileStat {
  mtime: number;
  is_folder: boolean;
  is_symlink: boolean;
  mode: number | null;
  readonly: boolean;
}

interface RustDirEntry {
  path: string;
  name: string;
  is_folder: boolean;
}

interface RustDirScan {
  entries: RustDirEntry[];
  skipped_symlinks: number;
}

/** the Rust probe_vault_in_location answer over IPC */
interface RustVaultTarget {
  exists: boolean;
  non_empty: boolean;
  is_vault: boolean;
}

/** one depth of the Rust vault walk: its files with their mtimes, and the folders below */
interface RustVaultLevel {
  files: Record<string, number>;
  folders: string[];
  skipped_symlinks: number;
}

/**
 * symlinks are unsupported: every listing skips them, and a scan that skipped
 * any says so once
 */
function logSkippedSymlinks(dir: string, count: number): void {
  if (count === 0) return;
  const noun: string = (count === 1) ? 'symlink' : 'symlinks';
  log.scope('host').debug(`skipped ${count} ${noun} (not supported yet) under ${dir}`);
}

/**
 * recursive walk in ONE IPC call (the Rust list_dir_entries command); the v2
 * plugin-fs readDir is shallow, so a JS walk would be a round-trip per dir.
 * Serves BOTH the port's recursive readDir (FLAT listing per the synth-core
 * contract — the media scan consumes it) and the file tree's listDirEntries
 */
async function walkDirEntries(rootPath: string): Promise<FileEntry[]> {
  const scan: RustDirScan = await invoke<RustDirScan>('list_dir_entries', { root: rootPath });
  logSkippedSymlinks(rootPath, scan.skipped_symlinks);
  return scan.entries.map((entry: RustDirEntry): FileEntry =>
                            ({ path: entry.path, name: entry.name, isFolder: entry.is_folder })
                          );
}

const fs: FsAdapter = {
  // shallow: the v2 plugin-fs readDir returns DirEntry (name/isDirectory, no path) —
  // rebuild the FileEntry with an absolute path per entry. recursive: the Rust walk.
  async readDir(path: string, options?: ReadDirOptions): Promise<FileEntry[]> {
    if (options?.recursive) return walkDirEntries(path);
    const listed = await tauriReadDir(path);
    const entries = listed.filter((entry) => !entry.isSymlink);
    logSkippedSymlinks(path, listed.length - entries.length);
    return Promise.all(
      entries.map(async (entry): Promise<FileEntry> => ({
        path: await tauriJoin(path, entry.name),
        name: entry.name,
        isFolder: entry.isDirectory,
      })),
    );
  },

  async listDirEntries(rootPath: string): Promise<FileEntry[]> {
    return walkDirEntries(rootPath);
  },

  // a write or a new folder rides a guarded Rust command, which resolves the folders on the
  // way, so a new path through a symlinked folder never lands past the vault
  async createDir(path: string, options?: CreateDirOptions): Promise<void> {
    const recursive: boolean = options?.recursive === true;
    await invoke('create_dir_path', { path, recursive });
  },

  async readTextFile(path: string): Promise<string> {
    return tauriReadTextFile(path);
  },

  // the mode applies to a new file, and the umask may narrow it
  async writeTextFile(path: string, contents: string, opts?: WriteOpts): Promise<void> {
    await invoke('write_text_path', { path, contents, mode: opts?.mode });
  },

  // the bytes ride the raw IPC body; the path rides a percent encoded header, and the mode a
  // header when one is asked
  async writeBinaryFile(path: string, contents: Uint8Array, opts?: WriteOpts): Promise<void> {
    const headers: Record<string, string> = { path: encodeURIComponent(path) };
    if (opts?.mode !== undefined) headers.mode = String(opts.mode);
    await invoke('write_binary_path', contents, { headers });
  },

  // a move or a delete reaches everything inside a folder, so both ride the guarded Rust
  // commands, which refuse a folder holding the vault list or the webview profile
  async renameFile(oldPath: string, newPath: string, opts: { replace: boolean }): Promise<void> {
    await invoke('rename_path', { from: oldPath, to: newPath, replace: opts.replace });
  },

  async removeFile(path: string): Promise<void> {
    await invoke('remove_path', { path, recursive: false });
  },

  // a file or a folder: the OS trash takes either
  async trashFile(path: string): Promise<void> {
    await invoke('trash_path', { path });
  },

  async removeDir(path: string, options?: RemoveDirOptions): Promise<void> {
    const recursive: boolean = options?.recursive === true;
    await invoke('remove_path', { path, recursive });
  },

  async exists(path: string): Promise<boolean> {
    return tauriExists(path);
  },

  async stat(path: string): Promise<FileStat> {
    const result: RustFileStat = await invoke<RustFileStat>('file_stat', { path });
    return {
      mtime: result.mtime,
      isFolder: result.is_folder,
      isSymlink: result.is_symlink,
      mode: result.mode,
      readonly: result.readonly,
    };
  },

  // one IPC call per folder depth: each depth's entries pass the `[vault]` scope here,
  // so the walk enters no folder it excludes. The texts come in one last call, after
  // every mtime is taken
  async scan(rootPath: string, opts: ScanOpts): Promise<VaultScan> {
    const gate: trug.VaultGate = trug.compileVaultScope(opts.scope, rootPath);
    const read: string[] = opts.read.map((ext: string): string => ext.toLowerCase());
    const mtimes: Record<string, number> = {};
    let skipped: number = 0;
    let folders: string[] = [rootPath];
    while (folders.length > 0) {
      const level: RustVaultLevel = await invoke<RustVaultLevel>('list_vault_level', { root: rootPath, folders });
      skipped += level.skipped_symlinks;
      for (const [file, mtime] of Object.entries(level.files)) {
        if (gate.file(file)) mtimes[file] = mtime;
      }
      folders = level.folders.filter((folder: string): boolean => gate.folder(folder));
    }
    logSkippedSymlinks(rootPath, skipped);
    const paths: string[] = Object.keys(mtimes)
                                  .filter((file: string): boolean => read.includes(twine.getFileExt(file)));
    const texts: Record<string, string> = (paths.length === 0)
                                        ? {}
                                        : await invoke<Record<string, string>>('read_vault_texts', { root: rootPath, paths });
    return { mtimes, texts };
  },
};

const path: PathAdapter = {
  async dirname(p: string): Promise<string> {
    return tauriDirname(p);
  },

  async basename(p: string): Promise<string> {
    return tauriBasename(p);
  },

  async join(...parts: string[]): Promise<string> {
    return tauriJoin(...parts);
  },
};

const dialog: DialogAdapter = {
  async confirm(message: string, options?: ConfirmOptions): Promise<boolean> {
    // v2 plugin-dialog renamed the icon field `type` -> `kind`.
    return tauriConfirm(message, options && {
      title: options.title,
      kind: options.type,
      okLabel: options.okLabel,
      cancelLabel: options.cancelLabel,
    });
  },

  async save(options?: SaveDialogOptions): Promise<string | null> {
    return tauriSave(options) as Promise<string | null>;
  },
};

/** the Rust vault registry (src-tauri/src/vault/registry.rs): Rust opens every folder dialog */
const vaults: VaultRegistryAdapter = {
  async list(): Promise<VaultInfo[]> {
    return invoke<VaultInfo[]>('list_vaults');
  },
  async pick(): Promise<VaultInfo | null> {
    return invoke<VaultInfo | null>('pick_vault');
  },
  async pickLocation(): Promise<string | null> {
    return invoke<string | null>('pick_vault_location');
  },
  async probeInLocation(name: string): Promise<VaultTarget> {
    const target: RustVaultTarget = await invoke<RustVaultTarget>('probe_vault_in_location', { name });
    return { exists: target.exists, nonEmpty: target.non_empty, isVault: target.is_vault };
  },
  async addInLocation(name: string): Promise<VaultInfo> {
    return invoke<VaultInfo>('add_vault_in_location', { name });
  },
  async remove(path: string): Promise<void> {
    await invoke('remove_vault', { path });
  },
  async rename(path: string, name: string): Promise<void> {
    await invoke('rename_vault', { path, name });
  },
};

const shell: ShellAdapter = {
  async reveal(path: string): Promise<void> {
    await tauriRevealItemInDir(path);
  },
  async openExternal(url: string, policy: ExternalLinkPolicy): Promise<void> {
    // link targets come from note content, which may be untrusted: only web and mail
    // links reach plugin-opener, whose capability url scope is the second guard
    if (!isExternalUrl(url)) {
      throw new Error(`refused to open "${url}": only http, https and mailto links open outside the app`);
    }
    if (policy.httpsOnly && url.toLowerCase().startsWith('http:')) {
      throw new Error(`refused to open "${url}": https only is on in the Links settings`);
    }
    await tauriOpenUrl(url);
  },
};

const EXTERNAL_PROTOCOLS: Set<string> = new Set(['http:', 'https:', 'mailto:']);

/**
 * a web link needs a host and a mail link an address; paths, file urls and every other
 * scheme the OS would run or browse locally are refused
 */
function isExternalUrl(url: string): boolean {
  if (url !== url.trim() || !URL.canParse(url)) return false;
  const parsed: URL = new URL(url);
  if (!EXTERNAL_PROTOCOLS.has(parsed.protocol)) return false;
  return (parsed.protocol === 'mailto:') ? (parsed.pathname !== '') : (parsed.hostname !== '');
}

/**
 * window: the current Tauri window's events (host/tauri-window). watch: the Tauri `notify`
 * fulfillment lives in $lib/watch/tauri-watch (the watch subscription is an app concern
 * gathered under $lib/watch, not a host request/response op)
 */
export const tauriPlatform: PlatformAdapter = { fs, path, dialog, shell, vaults, window: tauriWindow, watch: tauriWatch };
