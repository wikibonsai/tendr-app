/**
 * In-memory mock implementation of the platform adapter.
 * Used for Storybook stories and tests that need a working
 * filesystem without Tauri.
 */

import { twine } from '@wikibonsai/synth-core';
import * as trug from '@wikibonsai/trug-config';

import type {
  PlatformAdapter,
  DialogAdapter,
  ShellAdapter,
  CloseRequest,
  WindowAdapter,
  ConfirmOptions,
  SaveDialogOptions,
  VaultInfo,
  VaultRegistryAdapter,
  VaultTarget,
  FsAdapter,
  PathAdapter,
  FileStat,
  FileEntry,
  CreateDirOptions,
  RemoveDirOptions,
  ScanOpts,
  VaultScan,
} from '$lib/system/types';

interface MockFile {
  path: string;
  content: string;
  isFolder: boolean;
}

/** the fs ops a test can queue an injected failure against */
export type FailableMockFsOp =
  | 'readDir' | 'listDirEntries' | 'createDir' | 'readTextFile' | 'writeTextFile' | 'writeBinaryFile'
  | 'renameFile' | 'removeFile' | 'trashFile' | 'removeDir' | 'exists' | 'stat'
  | 'scan';

const FAILABLE_MOCK_FS_OPS: FailableMockFsOp[] = [
  'readDir', 'listDirEntries', 'createDir', 'readTextFile', 'writeTextFile', 'writeBinaryFile',
  'renameFile', 'removeFile', 'trashFile', 'removeDir', 'exists', 'stat',
  'scan',
];

/** the window a test fires: each event reaches every live subscription, and an unlisten ends its own */
export interface MockWindow extends WindowAdapter {
  fireFocusChanged: (focused: boolean) => void;
  fireCloseRequested: (request: CloseRequest) => Promise<void>;
  /** live subscriptions across both events */
  subscriptions: () => number;
}

/**
 * `PlatformAdapter` plus the failure-injection seam — additive, so every existing
 * consumer that types the return as PlatformAdapter is untouched
 */
export interface MockPlatform extends PlatformAdapter {
  /**
   * queue a rejection for the NEXT call of fs.`op` (FIFO — queue twice, the next
   * two calls fail). Later calls behave normally: default behavior is unchanged
   * for tests that never inject
   */
  failNext: (op: FailableMockFsOp, error?: Error) => void;
  window: MockWindow;
}

export function createMockPlatform(initialFiles: MockFile[] = []): MockPlatform {
  const files: Map<string, MockFile> = new Map();
  for (const f of initialFiles) {
    files.set(f.path, f);
  }

  // failure injection: per-op FIFO queues of errors; maybeFail() throws (inside the
  // async op → rejects) exactly once per queued entry, then the op is normal again.
  const failures: Map<FailableMockFsOp, Error[]> = new Map();
  function failNext(op: FailableMockFsOp, error?: Error): void {
    const queue: Error[] = failures.get(op) ?? [];
    queue.push(error ?? new Error(`injected ${op} failure`));
    failures.set(op, queue);
  }
  function maybeFail(op: FailableMockFsOp): void {
    const queue: Error[] | undefined = failures.get(op);
    if (queue && queue.length > 0) throw queue.shift() as Error;
  }

  // immediate children of a dir (flat; mirrors the shallow v2 plugin-fs readDir)
  function childrenOf(dirPath: string): FileEntry[] {
    const entries: FileEntry[] = [];
    const prefix: string = dirPath.endsWith('/') ? dirPath : dirPath + '/';
    for (const [filePath, file] of files) {
      if (filePath === dirPath) continue;
      if (!filePath.startsWith(prefix)) continue;
      const relative: string = filePath.slice(prefix.length);
      if (relative.includes('/')) continue; // direct child only
      entries.push({ path: filePath, name: relative, isFolder: file.isFolder });
    }
    return entries;
  }

  // every descendant of a root (flat; mirrors the list_dir_entries command)
  function descendantsOf(rootPath: string): FileEntry[] {
    const entries: FileEntry[] = [];
    const prefix: string = rootPath.endsWith('/') ? rootPath : rootPath + '/';
    for (const [filePath, file] of files) {
      if (filePath === rootPath) continue;
      if (!filePath.startsWith(prefix)) continue;
      entries.push({
        path: filePath,
        name: filePath.slice(filePath.lastIndexOf('/') + 1),
        isFolder: file.isFolder,
      });
    }
    return entries;
  }

  const fs: FsAdapter = {
    async readDir(path: string, options?: { recursive?: boolean }): Promise<FileEntry[]> {
      return options?.recursive ? descendantsOf(path) : childrenOf(path);
    },

    async listDirEntries(rootPath: string): Promise<FileEntry[]> {
      return descendantsOf(rootPath);
    },

    async createDir(path: string, _options?: CreateDirOptions): Promise<void> {
      files.set(path, { path, content: '', isFolder: true });
    },

    async readTextFile(path: string): Promise<string> {
      const file: MockFile | undefined = files.get(path);
      if (!file) throw new Error(`File not found: ${path}`);
      return file.content;
    },

    async writeTextFile(path: string, contents: string): Promise<void> {
      files.set(path, { path, content: contents, isFolder: false });
    },

    // binary content stored decoded-as-latin1 text — enough for existence/
    // shape assertions (the mock has no binary read surface)
    async writeBinaryFile(path: string, contents: Uint8Array): Promise<void> {
      let text: string = '';
      for (const byte of contents) { text += String.fromCharCode(byte); }
      files.set(path, { path, content: text, isFolder: false });
    },

    // without replace a taken name refuses, as the host does
    async renameFile(oldPath: string, newPath: string, opts: { replace: boolean }): Promise<void> {
      const file: MockFile | undefined = files.get(oldPath);
      if (!file) throw new Error(`File not found: ${oldPath}`);
      if (!opts.replace && newPath !== oldPath && files.has(newPath)) throw new Error(`File exists: ${newPath}`);
      files.delete(oldPath);
      files.set(newPath, { ...file, path: newPath });
    },

    async removeFile(path: string): Promise<void> {
      files.delete(path);
    },

    async trashFile(path: string): Promise<void> {
      files.delete(path);
    },

    async removeDir(path: string, _options?: RemoveDirOptions): Promise<void> {
      const prefix: string = path.endsWith('/') ? path : path + '/';
      for (const key of Array.from(files.keys())) {
        if (key === path || key.startsWith(prefix)) {
          files.delete(key);
        }
      }
    },

    async exists(path: string): Promise<boolean> {
      return files.has(path);
    },

    async stat(path: string): Promise<FileStat> {
      if (!files.has(path)) throw new Error(`File not found: ${path}`);
      const isFolder: boolean = files.get(path)!.isFolder;
      return { mtime: Date.now(), isFolder, isSymlink: false, mode: isFolder ? 0o755 : 0o644, readonly: false };
    },

    async scan(rootPath: string, opts: ScanOpts): Promise<VaultScan> {
      const result: VaultScan = { mtimes: {}, texts: {} };
      const prefix: string = rootPath.endsWith('/') ? rootPath : rootPath + '/';
      const read: string[] = opts.read.map((ext: string): string => ext.toLowerCase());
      const gate: trug.VaultGate = trug.compileVaultScope(opts.scope, rootPath);
      for (const [filePath, file] of files) {
        if (filePath.startsWith(prefix) && !file.isFolder && gate.file(filePath)) {
          result.mtimes[filePath] = Date.now();
          if (read.includes(twine.getFileExt(filePath))) result.texts[filePath] = file.content;
        }
      }
      return result;
    },
  };

  const path: PathAdapter = {
    async dirname(p: string): Promise<string> {
      const idx: number = p.lastIndexOf('/');
      return idx > 0 ? p.slice(0, idx) : '/';
    },

    async basename(p: string): Promise<string> {
      return p.split('/').pop() || '';
    },

    async join(...parts: string[]): Promise<string> {
      return parts.join('/').replace(/\/+/g, '/');
    },
  };

  const dialog: DialogAdapter = {
    async confirm(_message: string, _options?: ConfirmOptions): Promise<boolean> {
      return true;
    },

    async save(_options?: SaveDialogOptions): Promise<string | null> {
      return null;
    },
  };

  // no host dialog in the mock: every pick is a cancel, so nothing joins the list
  let vaultList: VaultInfo[] = [];
  const vaults: VaultRegistryAdapter = {
    async list(): Promise<VaultInfo[]> {
      return [...vaultList];
    },
    async pick(): Promise<VaultInfo | null> {
      return null;
    },
    async pickLocation(): Promise<string | null> {
      return null;
    },
    async probeInLocation(_name: string): Promise<VaultTarget> {
      throw new Error('pick a location for the new vault first');
    },
    async addInLocation(_name: string): Promise<VaultInfo> {
      throw new Error('pick a location for the new vault first');
    },
    async remove(path: string): Promise<void> {
      vaultList = vaultList.filter((v: VaultInfo): boolean => v.path !== path);
    },
    async rename(path: string, name: string): Promise<void> {
      if (!vaultList.some((v: VaultInfo): boolean => v.path === path)) { throw new Error(`no vault is listed at ${path}`); }
      vaultList = vaultList.map((v: VaultInfo): VaultInfo => (v.path === path ? { ...v, name } : v));
    },
  };

  const shell: ShellAdapter = {
    async reveal(_path: string): Promise<void> {
      // no-op in mock
    },
    async openExternal(_url: string): Promise<void> {
      // no-op in mock
    },
  };

  // the window: no host raises its events, so a test fires them at the live subscriptions
  const focusHandlers: Set<(focused: boolean) => void> = new Set();
  const closeHandlers: Set<(request: CloseRequest) => Promise<void>> = new Set();
  const appWindow: MockWindow = {
    async onFocusChanged(handler: (focused: boolean) => void): Promise<() => void> {
      focusHandlers.add(handler);
      return (): void => { focusHandlers.delete(handler); };
    },
    async onCloseRequested(handler: (request: CloseRequest) => Promise<void>): Promise<() => void> {
      closeHandlers.add(handler);
      return (): void => { closeHandlers.delete(handler); };
    },
    async destroy(): Promise<void> {
      // no window to close in mock
    },
    fireFocusChanged(focused: boolean): void {
      for (const handler of focusHandlers) handler(focused);
    },
    async fireCloseRequested(request: CloseRequest): Promise<void> {
      await Promise.all([...closeHandlers].map((handler) => handler(request)));
    },
    subscriptions(): number {
      return focusHandlers.size + closeHandlers.size;
    },
  };

  // wrap every failable fs op so a queued injection rejects that ONE call (async
  // wrapper → the throw becomes a rejection); the success-path impls above stay untouched.
  for (const op of FAILABLE_MOCK_FS_OPS) {
    const impl = fs[op] as (...args: unknown[]) => Promise<unknown>;
    (fs as unknown as Record<string, unknown>)[op] = async (...args: unknown[]): Promise<unknown> => {
      maybeFail(op);
      return impl(...args);
    };
  }

  return { fs, path, dialog, shell, vaults, window: appWindow, failNext };
}
