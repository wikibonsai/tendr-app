/**
 * acceptance harness — the REAL app stack over a STATEFUL in-memory fs, minus Svelte.
 *
 * This wires the same pieces +layout composes at runtime:
 *   - a real config core loaded from config.toml + t.doc.toml,
 *   - a real caudex core whose index is SEEDED by a real indexVault over
 *     the in-mem fs, so resolution (getUri / nodeState / getDocType) reflects reality,
 *   - a real createFileOps whose `index` is the caudex core's incremental ops and whose
 *     `resolveUri` is caudex.getUri — so create/rename/remove hit real caudex resolution.
 *
 * The parse PORT runs synchronously (parseFile) instead of in a Web Worker — WHERE parsing
 * runs is the host's call (kernel-contract ParseBackend), and inline is the test host.
 *
 * The fs is a real Map<path, content>: writeTextFile mutates it, renameFile moves the key
 * (without `replace` it refuses a taken name, as the host does), removeFile deletes it,
 * removeDir(recursive) drops every key under the prefix. That makes the desync-heal path,
 * folder-delete, rename/move, and dup-basename guards all observable
 */
import * as synthesis from '@wikibonsai/synth-core';
import { myco, twine } from '@wikibonsai/synth-core';
import * as trug from '@wikibonsai/trug-config';

import { createAddDoc } from '$lib/gui/synth-adapters';
import type { AppFileOps } from '$lib/gui/synth-adapters';
import type {
  FsAdapter, PathAdapter, IoPlatform, ParseBackend, FileEntry,
  CreateDirOptions, RemoveDirOptions, FileStat, ScanOpts, VaultScan,
} from '$lib/system';

// in-memory fs

/** the fs ops a test can queue an injected failure against */
export type FailableFsOp =
  | 'exists' | 'readTextFile' | 'writeTextFile' | 'writeBinaryFile'
  | 'renameFile' | 'removeFile' | 'trashFile' | 'removeDir' | 'createDir'
  | 'readDir' | 'stat' | 'scan';

/**
 * a stateful in-memory fs over a Map<path, content>: enough FsAdapter surface for BOTH the
 * caudex core (io.fs) and file-ops; every mutation shows in `files` (the raw map)
 */
export interface MemFs extends FsAdapter {
  /** the raw backing map — assert on it directly in tests */
  files: Map<string, string>;
  /**
   * queue a rejection for the NEXT call of `op` (FIFO — queue twice, the next two
   * calls fail). Later calls behave normally, so tests that never inject see the
   * default success-path fs unchanged. This is the failure-injection seam the
   * error-branch specs use to make disk ops reject
   */
  failNext: (op: FailableFsOp, error?: Error) => void;
}

const FAILABLE_FS_OPS: FailableFsOp[] = [
  'exists', 'readTextFile', 'writeTextFile', 'writeBinaryFile',
  'renameFile', 'removeFile', 'trashFile', 'removeDir', 'createDir',
  'readDir', 'stat', 'scan',
];

export function createMemFs(seed: Record<string, string> = {}): MemFs {
  const files: Map<string, string> = new Map(Object.entries(seed));
  const mtimes: Map<string, number> = new Map();
  let clock: number = 1;
  for (const p of files.keys()) mtimes.set(p, clock++);

  function touch(path: string): void {
    mtimes.set(path, ++clock);
  }

  // a file sits at the path, or a folder holding one (folders are implicit in the flat map)
  function occupied(p: string): boolean {
    if (files.has(p)) return true;
    const asDir: string = p.endsWith('/') ? p : p + '/';
    for (const key of files.keys()) if (key.startsWith(asDir)) return true;
    return false;
  }

  // failure injection: per-op FIFO queues of errors; maybeFail() throws (inside the
  // async op → rejects) exactly once per queued entry, then the op is normal again.
  const failures: Map<FailableFsOp, Error[]> = new Map();
  function failNext(op: FailableFsOp, error?: Error): void {
    const queue: Error[] = failures.get(op) ?? [];
    queue.push(error ?? new Error(`injected ${op} failure`));
    failures.set(op, queue);
  }
  function maybeFail(op: FailableFsOp): void {
    const queue: Error[] | undefined = failures.get(op);
    if (queue && queue.length > 0) throw queue.shift() as Error;
  }

  const fs: MemFs = {
    files,
    failNext,

    exists: async (p: string): Promise<boolean> => occupied(p),

    readTextFile: async (p: string): Promise<string> => {
      if (!files.has(p)) throw new Error(`ENOENT: ${p}`);
      return files.get(p) ?? '';
    },

    writeTextFile: async (p: string, contents: string): Promise<void> => {
      files.set(p, contents);
      touch(p);
    },

    writeBinaryFile: async (p: string, _contents: Uint8Array): Promise<void> => {
      files.set(p, '');
      touch(p);
    },

    // a file, or a folder whole: every file under it moves, as one OS rename does
    renameFile: async (oldPath: string, newPath: string, opts: { replace: boolean }): Promise<void> => {
      if (!occupied(oldPath)) throw new Error(`ENOENT: ${oldPath}`);
      if (!opts.replace && newPath !== oldPath && occupied(newPath)) throw new Error(`EEXIST: ${newPath}`);
      const prefix: string = oldPath + '/';
      for (const key of [...files.keys()]) {
        if (key !== oldPath && !key.startsWith(prefix)) continue;
        const content: string = files.get(key) ?? '';
        const moved: string = newPath + key.slice(oldPath.length);
        files.delete(key);
        files.set(moved, content);
        mtimes.delete(key);
        touch(moved);
      }
    },

    removeFile: async (p: string): Promise<void> => {
      files.delete(p);
      mtimes.delete(p);
    },
    // the OS trash takes a file or a folder whole
    trashFile: async (p: string): Promise<void> => {
      const prefix: string = p.endsWith('/') ? p : p + '/';
      for (const key of [...files.keys()]) {
        if (key === p || key.startsWith(prefix)) {
          files.delete(key);
          mtimes.delete(key);
        }
      }
    },

    removeDir: async (p: string, _options?: RemoveDirOptions): Promise<void> => {
      const prefix: string = p.endsWith('/') ? p : p + '/';
      for (const key of [...files.keys()]) {
        if (key.startsWith(prefix)) {
          files.delete(key);
          mtimes.delete(key);
        }
      }
    },

    createDir: async (_p: string, _options?: CreateDirOptions): Promise<void> => {
      // directories are implicit in the flat map — nothing to allocate
    },

    // recursive lists the files at every depth, as the host's walk does
    readDir: async (p: string, options?: { recursive?: boolean }): Promise<FileEntry[]> => {
      const prefix: string = p.endsWith('/') ? p : p + '/';
      const deep: boolean = options?.recursive ?? false;
      const entries: FileEntry[] = [];
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue;
        if (!deep && key.slice(prefix.length).includes('/')) continue;      // immediate children only
        entries.push({ path: key, name: key.slice(key.lastIndexOf('/') + 1), isFolder: false });
      }
      return entries;
    },

    listDirEntries: async (p: string): Promise<FileEntry[]> => {
      const prefix: string = p.endsWith('/') ? p : p + '/';
      const entries: FileEntry[] = [];
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue;
        entries.push({ path: key, name: key.slice(key.lastIndexOf('/') + 1), isFolder: false });
      }
      return entries;
    },

    stat: async (p: string): Promise<FileStat> => {
      if (files.has(p)) {
        return { mtime: mtimes.get(p) ?? 0, isFolder: false, isSymlink: false, mode: null, readonly: false };
      }
      return { mtime: 0, isFolder: true, isSymlink: false, mode: null, readonly: false };
    },

    scan: async (rootPath: string, opts: ScanOpts): Promise<VaultScan> => {
      const prefix: string = rootPath.endsWith('/') ? rootPath : rootPath + '/';
      const read: string[] = opts.read.map((ext: string): string => ext.toLowerCase());
      const gate: trug.VaultGate = trug.compileVaultScope(opts.scope, rootPath);
      const out: VaultScan = { mtimes: {}, texts: {} };
      for (const [key, content] of files) {
        if (!key.startsWith(prefix)) continue;
        if (!gate.file(key)) continue;
        out.mtimes[key] = mtimes.get(key) ?? 0;
        if (read.includes(twine.getFileExt(key))) out.texts[key] = content;
      }
      return out;
    },
  };

  // wrap every failable op so a queued injection rejects that ONE call (async wrapper
  // → the throw becomes a rejection); the success-path impls above stay untouched.
  for (const op of FAILABLE_FS_OPS) {
    const impl = fs[op] as (...args: unknown[]) => Promise<unknown>;
    (fs as unknown as Record<string, unknown>)[op] = async (...args: unknown[]): Promise<unknown> => {
      maybeFail(op);
      return impl(...args);
    };
  }
  return fs;
}

// path adapter

export function createMemPath(): PathAdapter {
  return {
    join: async (...parts: string[]): Promise<string> => {
      const joined: string = parts.filter((p: string): boolean => p.length > 0).join('/');
      // collapse any doubled slashes introduced by an absolute + relative join
      return joined.replace(/\/{2,}/g, '/');
    },
    dirname: async (p: string): Promise<string> => {
      const i: number = p.lastIndexOf('/');
      return i <= 0 ? '/' : p.slice(0, i);
    },
    basename: async (p: string): Promise<string> => p.slice(p.lastIndexOf('/') + 1),
  };
}

// parse backend

/** a synchronous ParseBackend — the test host runs parsing inline (no worker) */
export function createInlineParseBackend(): ParseBackend {
  return {
    parseFiles: async (files: Record<string, string>): Promise<myco.mkdn.ParseAllResult> => myco.mkdn.parseAll(files),
  };
}

// config fixtures

export const CONFIG_TOML: string = '[other]\n'
                                 + 'title = "Test Vault"\n';

/**
 * t.doc.toml the roster asserts against:
 *   - [doc] — root doctype, path "/", attrs = [title]
 *   - [index]   — prefix "i.", path "/tree/index/", attr resolution ON, attrs = [title, summary]
 *   - [meeting] — suffix ".mtg", path "/meetings/", attr resolution ON, attrs = [title, attendees]
 * Each doctype's attr SET differs, so scaffold output proves which doctype resolved.
 *
 * `attr = true` on index + meeting OPTS THEM IN to the resolver's attr('type') arm: the
 * almanac resolver only consults `attrs.type` for a doctype that declares `attr` (see the
 * "doctype resolution precedence" roster). Without it, the attr arm is inert for that doctype
 */
export const DOC_TOML: string = '\n'
                              + '[doc]\n'
                              + 'path  = "/"\n'
                              + 'attrs = ["title"]\n'
                              + '\n'
                              + '[index]\n'
                              + 'path   = "/tree/index/"\n'
                              + 'prefix = "i."\n'
                              + 'attr   = true\n'
                              + 'attrs  = ["title", "summary"]\n'
                              + '\n'
                              + '[meeting]\n'
                              + 'path   = "/meetings/"\n'
                              + 'suffix = ".mtg"\n'
                              + 'attr   = true\n'
                              + 'attrs  = ["title", "attendees"]\n';

// vault setup

export interface VaultHandle {
  fs: MemFs;
  path: PathAdapter;
  files: Map<string, string>;
  config: synthesis.ConfigCore;
  caudex: synthesis.CaudexCore;
  /** the full facade (synth.cmd.* commands), the same instance layout holds */
  synth: synthesis.Synth;
  /** the coordinator + the add-command adapter — the same grafted shape +layout provides */
  fileOps: AppFileOps;
  vaultPath: string;
}

export interface SetupVaultOpts {
  /** vault root (default '/vault') */
  vaultPath?: string;
  /** extra seed files (path -> content), merged over config fixtures */
  seed?: Record<string, string>;
  /** t.doc.toml override */
  docToml?: string;
  /** fallback name pattern when no name is typed (fileOps.createDoc('') ) */
  emptyName?: () => string;
  /**
   * the coordinator's app-side callbacks (docs sync, conflict) —
   * compose's `hooks` opt, for specs exercising the open-document seam
   */
  hooks?: synthesis.FileOpsHooks;
  /** where a delete sends the file (compose's `delDest` opt); unset, the trash */
  delDest?: () => synthesis.DelDest;
  /** the index's change signals (compose's `onIndex` opt): what the views re-read on */
  onIndex?: synthesis.ComposeOpts['onIndex'];
  /** when a tree-affecting change builds the tree (compose's `treeSettle` opt); unset, at once */
  treeSettle?: synthesis.ComposeOpts['treeSettle'];
}

/**
 * wire the whole real stack over a fresh in-mem fs and return the handles.
 * The caudex index is SEEDED by a real indexVault, so getUri/nodeState reflect the
 * seeded files immediately and every subsequent create/rename/remove mutates real
 * caudex resolution
 */
export async function setupVault(opts: SetupVaultOpts = {}): Promise<VaultHandle> {
  const vaultPath: string = opts.vaultPath ?? '/vault';
  const docToml: string = opts.docToml ?? DOC_TOML;

  const seed: Record<string, string> = {
    [`${vaultPath}/config.toml`]: CONFIG_TOML,
    [`${vaultPath}/t.doc.toml`]: docToml,
    ...(opts.seed ?? {}),
  };
  const fs: MemFs = createMemFs(seed);
  const path: PathAdapter = createMemPath();
  const io: IoPlatform = { fs, path };

  // REAL stack over the in-mem fs + inline parse: the same compose +layout runs, opened
  // in the same order, so the seeded .md files resolve from the start.
  const synth: synthesis.Synth = synthesis.compose({ io, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => vaultPath,
    emptyName: opts.emptyName,
    hooks: opts.hooks,
    delDest: opts.delDest,
    onIndex: opts.onIndex,
    treeSettle: opts.treeSettle,
  });
  const { config, caudex: caudexCore } = synth;
  await config.load(vaultPath);
  await synth.build();

  const resolveName = (name: string): string | null => caudexCore.describeRef(name).uri;
  const appFileOps: AppFileOps = {
    ...synth.file,
    createDoc: createAddDoc({
      cmd: synth.cmd,
      resolveDocType: (filename: string): string | undefined => config.resolveDocType(filename),
      daily: {
        docTypeOpts: config.docTypeOpts,
        dailyDoctype: (): string | undefined => undefined,
        resolveUri: resolveName,
      },
    }),
  };

  return { fs, path, files: fs.files, config, caudex: caudexCore, synth, fileOps: appFileOps, vaultPath };
}
