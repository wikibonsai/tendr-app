/**
 * file-op integrity: every byte a user had stays on disk, is rewritten on purpose, or sits in
 * the trash, and the index and open documents agree with the disk afterwards. Each spec pins
 * the TARGET behavior; a red spec is a confirmed bug on the work list.
 *
 * The rig is the real app stack (vault config, indexVault-seeded caudex, real createFileOps,
 * the real documents store wired as build.ts and init.ts wire it) over the harness's in-mem fs,
 * with four host behaviors the bare harness fs lacks: a folder rename moves its contents, a
 * recursive readDir lists nested files, a binary write keeps its bytes, and the trash keeps
 * what it takes
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend, CONFIG_TOML, DOC_TOML } from '../feat/harness';
import type { MemFs } from '../feat/harness';
import { autoSaveOn, createDocumentsStore } from '$lib/gui/state/documents';
import type { FileConflict } from '$lib/gui/state';
import { createFollowReplaced, createMarkDeleted } from '$lib/gui/state/auto-close';
import type { MultiplexStore, SettingsStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { closeSave } from '$lib/gui/close-save';
import { createConflictActions, raiseConflict } from '$lib/gui/tools/editor/conflict';
import type { ConflictActions } from '$lib/gui/tools/editor/conflict';
import { createSettingsStore } from '$lib/gui/state/settings';
import { createStateFiles, type StateFiles } from '$lib/gui/state/state-files';
import { createFsStorage } from '$lib/gui/workspace/workspace';
import { closeGuardDocs, confirmCloseDeleted, saveTab, type CloseGuardConfirm, type CloseGuardPlatform, type CloseGuardVault } from '$lib/gui/close-tab';
import { createOverwrite } from '$lib/gui/interact/name-conflict';
import type { StandingFailure } from '$lib/gui/interact/toast';
import { coordFsAdapter, copyToDisk, deleteFromDisk, moveOnDisk } from '$lib/gui/tools/tree/file/actions';
import type { FsAdapter as TreeFsAdapter } from '$lib/gui/tools/tree/file/actions';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { isMarkdownRename, listToTree } from '$lib/gui/tools/tree/file/utils';
import type { FileEntry, FileStat, PathAdapter, PlatformAdapter } from '$lib/system/types';

// rig

type DocumentsStore = ReturnType<typeof createDocumentsStore>;

interface Rig {
  fs: MemFs;
  files: Map<string, string>;
  /** what the trash holds: path -> bytes at the moment it was trashed */
  trash: Map<string, string>;
  synth: synthesis.Synth;
  documents: DocumentsStore;
  /** the panes and their tabs; `open` adds each tab to the main pane */
  multiplex: MultiplexStore;
  /** the main pane's id */
  pane: string;
  /** the focused pane, as init.ts holds it */
  activeNodeId: Writable<string>;
  /** the last focused pane that held an editor, as init.ts holds it */
  activeNodeIdWithEditor: Writable<string>;
  /** titles of the failures the user was told about (the toast store's fail) */
  told: string[];
  /** the conflict banners raised, through build.ts's onConflict */
  conflicts: Writable<FileConflict[]>;
  /** open a clean tab on a vault file, as nav does: in the main pane, or in `pane` */
  open(path: string, pane?: string): string;
  doc(id: string): MkdnDoc;
}

interface RigOpts {
  /** model a case-insensitive volume (macOS APFS default): exists() ignores case */
  caseInsensitive?: boolean;
  /** where a delete sends a file, as the "When a file is deleted" setting says; the trash when unset */
  delDest?: synthesis.DelDest;
  /** the Auto save setting; on when unset */
  autoSave?: boolean;
}

function hostFs(seed: Record<string, string>, opts: RigOpts, trash: Map<string, string>): MemFs {
  const fs: MemFs = createMemFs({ '/vault/config.toml': CONFIG_TOML, '/vault/t.doc.toml': DOC_TOML, ...seed });
  const renameFile: MemFs['renameFile'] = fs.renameFile;
  const readDir: MemFs['readDir'] = fs.readDir;
  const trashFile: NonNullable<MemFs['trashFile']> = fs.trashFile as NonNullable<MemFs['trashFile']>;
  const exists: MemFs['exists'] = fs.exists;
  // a path as the volume compares names
  function fold(p: string): string {
    return opts.caseInsensitive ? p.toLowerCase() : p;
  }
  // an entry other than `from` sits at `to`: a file there, or a folder holding one
  function takenByOther(from: string, to: string): boolean {
    if (fold(from) === fold(to)) return false;
    return [...fs.files.keys()].some((k: string): boolean => (fold(k) === fold(to)) || fold(k).startsWith(`${fold(to)}/`));
  }
  // a real rename moves a folder with everything under it, and without replace refuses a taken name
  fs.renameFile = async (from: string, to: string, o: { replace: boolean }): Promise<void> => {
    if (!o.replace && takenByOther(from, to)) throw new Error(`EEXIST: ${to}`);
    if (fs.files.has(from)) return renameFile(from, to, o);
    const under: string[] = [...fs.files.keys()].filter((k: string): boolean => k.startsWith(`${from}/`));
    if (under.length === 0) throw new Error(`ENOENT: ${from}`);
    for (const key of under) {
      const content: string = fs.files.get(key) as string;
      fs.files.delete(key);
      fs.files.set(to + key.slice(from.length), content);
    }
  };
  // a real recursive listing reaches nested files
  fs.readDir = async (path: string, o?: { recursive?: boolean }): Promise<FileEntry[]> =>
    (o?.recursive ? (fs.listDirEntries as (p: string) => Promise<FileEntry[]>)(path) : readDir(path));
  // a real binary write keeps the bytes
  fs.writeBinaryFile = async (path: string, contents: Uint8Array): Promise<void> => fs.writeTextFile(path, new TextDecoder().decode(contents));
  // a real trash keeps the bytes
  fs.trashFile = async (path: string): Promise<void> => {
    for (const [key, content] of fs.files) if (key === path || key.startsWith(`${path}/`)) trash.set(key, content);
    await trashFile(path);
  };
  if (opts.caseInsensitive) {
    fs.exists = async (path: string): Promise<boolean> => {
      const want: string = path.toLowerCase();
      for (const key of fs.files.keys()) {
        const have: string = key.toLowerCase();
        if (have === want || have.startsWith(`${want}/`)) return true;
      }
      return exists(path);
    };
  }
  return fs;
}

async function rig(seed: Record<string, string>, opts: RigOpts = {}): Promise<Rig> {
  const trash: Map<string, string> = new Map();
  const fs: MemFs = hostFs(seed, opts, trash);
  const path: PathAdapter = createMemPath();
  const told: string[] = [];
  const conflicts: Writable<FileConflict[]> = writable([]);
  const documents: DocumentsStore = createDocumentsStore(
    { fs, path } as unknown as PlatformAdapter,
    (title: string): void => { told.push(title); },
    (): boolean => autoSaveOn({ autoSave: opts.autoSave }),
  );
  const multiplex: MultiplexStore = createMultiplexStore((keep: Set<string>): string[] => documents.pruneExcept(keep));
  const mainPane: string = get(multiplex).children[1].children[0].id;
  const activeNodeId: Writable<string> = writable(mainPane);
  const activeNodeIdWithEditor: Writable<string> = writable(mainPane);
  const synth: synthesis.Synth = synthesis.compose({ io: { fs, path }, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => '/vault',
    flushBuffers: documents.flushForPlan,
    delDest: (): synthesis.DelDest => opts.delDest ?? 'trash',
    hooks: {
      docs: {
        getOpenPaths: (): Map<string, string> => {
          const open: Map<string, string> = new Map();
          for (const [id, d] of Object.entries(get(documents))) if (d.path) open.set(id, d.path);
          return open;
        },
        syncFromDisk: (id: string, content: string, mtime: number): void => documents.syncFromDisk(id, content, mtime),
        markDeletedByPath: (p: string): void => documents.markDeletedByPath(p),
        isDirty: (id: string): boolean => get(documents)[id]?.isDirty ?? false,
        getBuffer: (id: string): string | undefined => get(documents)[id]?.mkdn,
        renameDocument: (o: string, n: string): void => documents.renameDocument(o, n),
      },
      onConflict: (p: string, itemId: string): void => raiseConflict(conflicts, p, itemId),
    },
  });
  await synth.config.load('/vault');
  await synth.build();
  documents.setFileWrite(synth.file.update);
  documents.setFileRead((uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }));
  documents.setStateWrite(synth.file.write);
  return {
    fs, files: fs.files, trash, synth, documents, multiplex, pane: mainPane, activeNodeId, activeNodeIdWithEditor, told, conflicts,
    open: (p: string, pane: string = mainPane): string => {
      const id: string = documents.openMkdn({
        path: p, filename: twine.basename(p), mkdn: fs.files.get(p) as string,
        isDirty: false, lastModified: 0, lastSaved: 0,
      });
      multiplex.addItem(pane, id, 'Editor', twine.basename(p));
      return id;
    },
    doc: (id: string): MkdnDoc => get(documents)[id],
  };
}

/** the file tree FileTree builds over the rig's vault: every file, and every folder above one */
function vaultTree(r: Rig): FileSystemNode {
  const entries: Map<string, { path: string; name: string; isFolder: boolean }> = new Map();
  for (const file of r.files.keys()) {
    entries.set(file, { path: file, name: twine.basename(file), isFolder: false });
    for (let dir: string = twine.dirname(file); dir !== '/vault'; dir = twine.dirname(dir)) {
      entries.set(dir, { path: dir, name: twine.basename(dir), isFolder: true });
    }
  }
  return { path: '/vault', name: 'vault', type: 'folder', children: listToTree([...entries.values()]), expanded: true };
}

/** the coordinated adapter the file tree routes its disk mutations through, as FileTree builds it */
function treeFs(r: Rig): TreeFsAdapter {
  return coordFsAdapter(r.fs, r.synth.file, r.synth.cmd);
}

/** the vault's markdown files, path -> bytes */
function notes(r: Rig): Record<string, string> {
  return Object.fromEntries([...r.files].filter(([k]: [string, string]): boolean => k.endsWith('.md')));
}

/** fail the nth writeTextFile from now (1-based), the way a full disk refuses one write */
function failNthWrite(r: Rig, n: number): void {
  const write: MemFs['writeTextFile'] = r.fs.writeTextFile;
  let count: number = 0;
  r.fs.writeTextFile = async (p: string, c: string): Promise<void> => {
    count++;
    if (count === n) throw new Error('ENOSPC: no space left on device');
    return write(p, c);
  };
}

afterEach(() => { vi.useRealTimers(); });

// ================================================================== the rig's host: a move never replaces

describe('the rig\'s host refuses a rename without replace onto a taken name, as rename_path does', () => {

  it('error: a file onto a taken file refuses and keeps both', async () => {
    const fs: MemFs = hostFs({ '/vault/a.md': 'a\n', '/vault/b.md': 'b\n' }, {}, new Map());
    await expect(fs.renameFile('/vault/a.md', '/vault/b.md', { replace: false })).rejects.toThrow('EEXIST: /vault/b.md');
    expect(fs.files.get('/vault/a.md')).toBe('a\n');
    expect(fs.files.get('/vault/b.md')).toBe('b\n');
  });

  it('error: a folder onto a folder that holds a file refuses and moves nothing', async () => {
    const fs: MemFs = hostFs({ '/vault/box/a.md': 'a\n', '/vault/crate/b.md': 'b\n' }, {}, new Map());
    await expect(fs.renameFile('/vault/box', '/vault/crate', { replace: false })).rejects.toThrow('EEXIST: /vault/crate');
    expect(fs.files.get('/vault/box/a.md')).toBe('a\n');
    expect(fs.files.has('/vault/crate/a.md')).toBe(false);
  });

  it('error: on a case-insensitive volume, a file onto a name another file holds in another case refuses', async () => {
    const fs: MemFs = hostFs({ '/vault/a/Note.md': 'a\n', '/vault/b/note.md': 'b\n' }, { caseInsensitive: true }, new Map());
    await expect(fs.renameFile('/vault/a/Note.md', '/vault/b/Note.md', { replace: false })).rejects.toThrow('EEXIST: /vault/b/Note.md');
    expect(fs.files.get('/vault/a/Note.md')).toBe('a\n');
    expect(fs.files.get('/vault/b/note.md')).toBe('b\n');
  });

  it('happy path: an atomic write\'s swap replaces its file', async () => {
    const fs: MemFs = hostFs({ '/vault/.a.md.tmp': 'new\n', '/vault/a.md': 'old\n' }, {}, new Map());
    await fs.renameFile('/vault/.a.md.tmp', '/vault/a.md', { replace: true });
    expect(fs.files.get('/vault/a.md')).toBe('new\n');
    expect(fs.files.has('/vault/.a.md.tmp')).toBe(false);
  });

});

// ================================================================== multi-file plans: all or nothing

interface PartialPlanCase {
  name: string;
  seed: Record<string, string>;
  /** which write of the plan fails (1-based) */
  failAt: number;
  run(r: Rig): Promise<unknown>;
}

const PARTIAL_PLAN_CASES: PartialPlanCase[] = [
  {
    name: 'a rename whose FIRST link rewrite fails leaves every file as it was',
    seed: { '/vault/target.md': 'body\n', '/vault/a.md': 'see [[target]]\n', '/vault/b.md': 'also [[target]]\n' },
    failAt: 1,
    run: (r: Rig): Promise<unknown> => r.synth.cmd.rename('target', 'renamed'),
  },
  {
    name: 'a rename whose SECOND link rewrite fails leaves every file as it was',
    seed: { '/vault/target.md': 'body\n', '/vault/a.md': 'see [[target]]\n', '/vault/b.md': 'also [[target]]\n' },
    failAt: 2,
    run: (r: Rig): Promise<unknown> => r.synth.cmd.rename('target', 'renamed'),
  },
  {
    name: 'a retype whose SECOND rewrite fails leaves every file as it was',
    seed: { '/vault/a.md': ': rel :: [[b]]\n', '/vault/b.md': ': rel :: [[a]]\n' },
    failAt: 2,
    run: (r: Rig): Promise<unknown> => r.synth.cmd.retype('rel', 'kin', synthesis.kernel.TERM.MODEL.REF.ATTR),
  },
];

describe('a multi-file plan that fails midway leaves no partial state', () => {

  for (const c of PARTIAL_PLAN_CASES) {
    it(c.name, async () => {
      const r: Rig = await rig(c.seed);
      const before: Record<string, string> = notes(r);
      failNthWrite(r, c.failAt);
      await expect(c.run(r)).rejects.toThrow(/ENOSPC/);
      expect(notes(r)).toEqual(before);
    });
  }

  it('a rename whose link rewrite fails still resolves the old name in the index', async () => {
    const r: Rig = await rig(PARTIAL_PLAN_CASES[0].seed);
    failNthWrite(r, 1);
    await expect(r.synth.cmd.rename('target', 'renamed')).rejects.toThrow(/ENOSPC/);
    expect(r.synth.caudex.describeRef('target').uri).toBe('/vault/target.md');
  });

});

// ================================================================== folder prefix: a sibling is not a child

describe('a folder op touches only docs INSIDE the folder, never a sibling sharing its prefix', () => {

  // the file tree passes the folder path with no trailing slash
  it('a folder delete does not mark the open sibling "boxer.md" deleted', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/boxer.md': 'sib\n' });
    const id: string = r.open('/vault/boxer.md');
    r.documents.markDeletedByPath('/vault/box');
    expect(r.doc(id).isDeleted).toBeFalsy();
  });

  it('unsaved edits in the sibling "boxer.md" still save after a folder delete', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/boxer.md': 'sib\n' });
    const id: string = r.open('/vault/boxer.md');
    r.documents.updateMkdn(id, 'sib edited\n');
    r.documents.markDeletedByPath('/vault/box');
    await r.documents.save(id);
    expect(r.files.get('/vault/boxer.md')).toBe('sib edited\n');
  });

  it('a folder move does not repoint the open sibling "boxer.md"', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/boxer.md': 'sib\n', '/vault/sub/.keep': '' });
    const id: string = r.open('/vault/boxer.md');
    await moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/box', '/vault/sub');
    expect(r.doc(id).path).toBe('/vault/boxer.md');
  });

});

// ================================================================== folder move (cmd.move on a dir)

describe('a folder move keeps the index on the moved files', () => {

  it('a note inside a moved folder resolves at its new address', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/sub/.keep': '' });
    await r.synth.cmd.move('/vault/box', '/vault/sub/box');
    expect(r.synth.caudex.describeRef('in').uri).toBe('/vault/sub/box/in.md');
  });

  it('a note inside a moved folder can be renamed right after the move', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/sub/.keep': '' });
    await r.synth.cmd.move('/vault/box', '/vault/sub/box');
    await r.synth.cmd.rename('in', 'out');
    expect(r.files.get('/vault/sub/box/out.md')).toBe('in\n');
  });

  it('a folder named like a note elsewhere ("box/" vs "notes/box.md") still moves', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/sub/.keep': '', '/vault/notes/box.md': 'n\n' });
    await r.synth.cmd.move('/vault/box', '/vault/sub/box');
    expect(r.files.get('/vault/sub/box/in.md')).toBe('in\n');
  });

  it('an open doc inside a moved folder follows it, and its unsaved edits save at the new address', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/boxer.md': 'sib\n', '/vault/sub/.keep': '' });
    const id: string = r.open('/vault/box/in.md');
    r.documents.updateMkdn(id, 'in edited\n');
    await r.synth.cmd.move('/vault/box', '/vault/sub/box');
    expect(r.doc(id).path).toBe('/vault/sub/box/in.md');
    await r.documents.save(id);
    expect(r.files.get('/vault/sub/box/in.md')).toBe('in edited\n');
    expect(r.files.has('/vault/box/in.md')).toBe(false);
    expect(r.files.get('/vault/boxer.md')).toBe('sib\n');
  });

});

// ================================================================== same basename in two folders

describe('a file tree rename acts on the file the user picked', () => {

  // FileTreeView.applyRename, verbatim: a markdown rename goes by NAME through cmd.rename
  async function treeRename(r: Rig, oldPath: string, newName: string): Promise<void> {
    if (isMarkdownRename(oldPath, newName)) {
      await r.synth.cmd.rename(twine.filename(oldPath), newName.endsWith('.md') ? newName.slice(0, -3) : newName);
    } else {
      await r.synth.cmd.move(oldPath, `${twine.dirname(oldPath)}/${newName}`);
    }
  }

  it('renaming b/note.md when a/note.md also exists refuses and changes neither file', async () => {
    const r: Rig = await rig({ '/vault/a/note.md': 'A\n', '/vault/b/note.md': 'B\n' });
    await expect(treeRename(r, '/vault/b/note.md', 'renamed.md')).rejects.toThrow();
    expect(r.files.get('/vault/a/note.md')).toBe('A\n');
    expect(r.files.get('/vault/b/note.md')).toBe('B\n');
  });

});

// ================================================================== case-insensitive volume

describe('a case-only rename on a case-insensitive volume (macOS default)', () => {

  it('"foo" -> "Foo" lands: the file is not a duplicate of itself', async () => {
    const r: Rig = await rig({ '/vault/foo.md': 'x\n', '/vault/a.md': '[[foo]]\n' }, { caseInsensitive: true });
    await r.synth.cmd.rename('foo', 'Foo');
    expect(r.files.get('/vault/Foo.md')).toBe('x\n');
  });

  it('"pic.png" -> "Pic.png" lands: media is not its own occupant', async () => {
    const r: Rig = await rig({ '/vault/pic.png': 'bytes', '/vault/a.md': '![[pic.png]]\n' }, { caseInsensitive: true });
    await r.synth.cmd.move('/vault/pic.png', '/vault/Pic.png');
    expect(r.files.get('/vault/Pic.png')).toBe('bytes');
    expect(r.files.has('/vault/pic.png')).toBe(false);
  });

  it('"Box/" -> "box/" lands: the folder is not its own occupant, and its open doc follows', async () => {
    const r: Rig = await rig({ '/vault/Box/in.md': 'in\n' }, { caseInsensitive: true });
    const id: string = r.open('/vault/Box/in.md');
    await r.synth.cmd.move('/vault/Box', '/vault/box');
    expect(r.files.get('/vault/box/in.md')).toBe('in\n');
    expect(r.files.has('/vault/Box/in.md')).toBe(false);
    expect(r.doc(id).path).toBe('/vault/box/in.md');
  });

});

// ================================================================== file tree delete and move

describe('a file tree delete keeps the unsaved edits of what it deletes', () => {

  it('happy path: a tree delete of a note with unsaved edits sends the edited bytes to the trash', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'a edited\n');
    await deleteFromDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a.md', 'file');
    expect(r.trash.get('/vault/a.md')).toBe('a edited\n');
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

  it('happy path: a folder delete sends the unsaved edits of a note inside it to the trash', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n' });
    const id: string = r.open('/vault/box/in.md');
    r.documents.updateMkdn(id, 'in edited\n');
    await deleteFromDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/box', 'folder');
    expect(r.trash.get('/vault/box/in.md')).toBe('in edited\n');
    expect(r.files.has('/vault/box/in.md')).toBe(false);
  });

  it('edge case: after an rm delete, a flush of the deleted tab does not recreate the file', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' }, { delDest: 'rm' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'a edited\n');
    await deleteFromDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a.md', 'file');
    // FileTreeView.handleDelete marks the tab deleted; the user keeps typing in it
    r.documents.markDeletedByPath('/vault/a.md');
    r.documents.updateMkdn(id, 'typed after the delete\n');
    await r.documents.flushForPlan();
    expect(r.files.has('/vault/a.md')).toBe(false);
    expect(r.trash.size).toBe(0);
  });

});

describe('a delete with Auto-close deleted files on closes the clean tab for good', () => {

  /** the delete step as init.ts and the trees build it, with the setting on */
  function markDeletedWithSetting(r: Rig): (path: string) => void {
    const settings: SettingsStore = writable({ autoCloseDeleted: true }) as unknown as SettingsStore;
    return createMarkDeleted({ documents: r.documents, multiplex: r.multiplex, settings });
  }

  it('happy path: the clean tab closes, and reopen brings no tab back on the gone file', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/b.md': 'b\n' });
    r.open('/vault/b.md');
    const id: string = r.open('/vault/a.md');
    await deleteFromDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a.md', 'file');
    markDeletedWithSetting(r)('/vault/a.md');
    expect(r.multiplex.findNodeWithItem(id)).toBeNull();
    expect(r.multiplex.reopenLastClosed()).toBeNull();
  });

  it('happy path: the closed tab leaves no doc behind: the session snapshot holds no entry on the gone file', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/b.md': 'b\n' });
    const keptId: string = r.open('/vault/b.md');
    const id: string = r.open('/vault/a.md');
    await deleteFromDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a.md', 'file');
    markDeletedWithSetting(r)('/vault/a.md');
    expect(r.doc(id)).toBeUndefined();
    await r.documents.persist('/cfg');
    const snapshot: Record<string, MkdnDoc> = JSON.parse(r.files.get('/cfg/documents.json') as string);
    expect(Object.keys(snapshot)).toEqual([keptId]);
  });

  it('edge case: a tab with unsaved edits whose file vanished behind the app stays open, flagged deleted, with its text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/b.md': 'b\n' });
    r.open('/vault/b.md');
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'a edited\n');
    r.files.delete('/vault/a.md');
    markDeletedWithSetting(r)('/vault/a.md');
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
    expect(r.doc(id)).toMatchObject({ isDeleted: true, isDirty: true, mkdn: 'a edited\n' });
  });

});

describe('a file tree move refuses what the move command refuses', () => {

  it('error: a tree move of "Note.md" into a folder holding "note.md" refuses and changes neither file', async () => {
    const r: Rig = await rig({ '/vault/a/Note.md': 'A\n', '/vault/b/note.md': 'B\n' }, { caseInsensitive: true });
    await expect(moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a/Note.md', '/vault/b'))
      .rejects.toBeInstanceOf(synthesis.DuplicateFilenameError);
    expect(r.files.get('/vault/a/Note.md')).toBe('A\n');
    expect(r.files.get('/vault/b/note.md')).toBe('B\n');
    expect(r.files.has('/vault/b/Note.md')).toBe(false);
  });

  it('error: a tree move of a folder into its own subfolder refuses and changes nothing', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/box/sub/deep.md': 'deep\n' });
    const before: Record<string, string> = Object.fromEntries(r.files);
    await expect(moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/box', '/vault/box/sub'))
      .rejects.toThrow('cannot move the folder "/vault/box" into itself');
    expect(Object.fromEntries(r.files)).toStrictEqual(before);
  });

});

describe('a file tree move carries the open docs with it', () => {

  it('happy path: a note dragged into a folder keeps its open doc on it', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/sub/.keep': '' });
    const id: string = r.open('/vault/a.md');
    await moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/a.md', '/vault/sub');
    expect(r.doc(id).path).toBe('/vault/sub/a.md');
  });

  it('happy path: a folder dragged into another keeps the open docs inside on them', async () => {
    const r: Rig = await rig({ '/vault/box/in.md': 'in\n', '/vault/box/deep/low.md': 'low\n', '/vault/sub/.keep': '' });
    const inId: string = r.open('/vault/box/in.md');
    const lowId: string = r.open('/vault/box/deep/low.md');
    await moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/box', '/vault/sub');
    expect(r.doc(inId).path).toBe('/vault/sub/box/in.md');
    expect(r.doc(lowId).path).toBe('/vault/sub/box/deep/low.md');
  });

});

describe('an Overwrite leaves no clean tab on the old text', () => {

  // the taken name dialog's Overwrite, as the tree runs it: delete the occupant, then land. The
  // occupant's tabs learn it left as a tree delete tells them (FileTreeView.handleDelete), and once
  // the item lands, its clean tabs follow to what landed (createFollowReplaced)
  async function overwrite(r: Rig, occupant: string, as?: 'uri'): Promise<void> {
    const remove = createOverwrite(
      r.synth,
      (title: string): void => { r.told.push(title); },
      (gone: { existingUri: string }): void => { r.documents.markDeletedByPath(gone.existingUri); },
    );
    const conflict: { filename: string; existingUri: string } = {
      filename: (as === 'uri') ? twine.basename(occupant) : twine.filename(occupant),
      existingUri: occupant,
    };
    expect(await remove(conflict, as ? { as } : undefined)).toBe(true);
  }

  async function followLanded(r: Rig, occupant: string, landed: string): Promise<void> {
    await createFollowReplaced({
      documents: r.documents,
      multiplex: r.multiplex,
      activeNodeId: r.activeNodeId,
      activeNodeIdWithEditor: r.activeNodeIdWithEditor,
    })(occupant, landed);
  }

  // a tree drop: settleDropConflict overwrites by uri, lands the move, then follows
  async function overwriteMove(r: Rig, source: string, folder: string): Promise<void> {
    const occupant: string = `${folder}/${twine.basename(source)}`;
    await overwrite(r, occupant, 'uri');
    expect(await moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), source, folder)).toEqual({ newPath: occupant });
    await followLanded(r, occupant, occupant);
  }

  it('happy path: the moved note lands, the old one goes to the trash, and its open tab shows the moved note', async () => {
    const r: Rig = await rig({ '/vault/a/n.md': 'moved\n', '/vault/b/n.md': 'occupant\n', '/vault/b/.keep': '' });
    const id: string = r.open('/vault/b/n.md');
    await overwriteMove(r, '/vault/a/n.md', '/vault/b');
    expect(notes(r)).toStrictEqual({ '/vault/b/n.md': 'moved\n' });
    expect(r.trash.get('/vault/b/n.md')).toBe('occupant\n');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b/n.md', mkdn: 'moved\n', isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
    expect(r.told).toEqual([]);
  });

  it('happy path: unsaved edits in the overwritten note go to the trash, and its tab shows the moved note', async () => {
    const r: Rig = await rig({ '/vault/a/n.md': 'moved\n', '/vault/b/n.md': 'occupant\n', '/vault/b/.keep': '' });
    const id: string = r.open('/vault/b/n.md');
    r.documents.updateMkdn(id, 'occupant edited\n');
    await overwriteMove(r, '/vault/a/n.md', '/vault/b');
    expect(r.trash.get('/vault/b/n.md')).toBe('occupant edited\n');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b/n.md', mkdn: 'moved\n', isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
  });

  it('warning: with Auto save off, unsaved edits stay in the overwritten note\'s tab, flagged deleted, and its save writes nothing over the moved note', async () => {
    const r: Rig = await rig({ '/vault/a/n.md': 'moved\n', '/vault/b/n.md': 'occupant\n', '/vault/b/.keep': '' }, { autoSave: false });
    const id: string = r.open('/vault/b/n.md');
    r.documents.updateMkdn(id, 'occupant edited\n');
    await overwriteMove(r, '/vault/a/n.md', '/vault/b');
    expect(r.trash.get('/vault/b/n.md')).toBe('occupant\n');
    expect(r.doc(id)).toMatchObject({ mkdn: 'occupant edited\n', isDirty: true, isDeleted: true });
    // the user keeps typing in the old tab, then saves
    r.documents.updateMkdn(id, 'occupant edited, typed after\n');
    await r.documents.flushForPlan();
    await r.documents.save(id);
    expect(notes(r)).toStrictEqual({ '/vault/b/n.md': 'moved\n' });
    expect(get(r.conflicts)).toEqual([]);
  });

  it('happy path: when the moved note had its own tab, the overwritten note\'s tab closes and one tab shows the moved note', async () => {
    const r: Rig = await rig({ '/vault/a/n.md': 'moved\n', '/vault/b/n.md': 'occupant\n', '/vault/b/.keep': '' });
    const movedId: string = r.open('/vault/a/n.md');
    const occupantId: string = r.open('/vault/b/n.md');
    await overwriteMove(r, '/vault/a/n.md', '/vault/b');
    expect(r.doc(movedId)).toMatchObject({ path: '/vault/b/n.md', mkdn: 'moved\n' });
    expect(r.multiplex.findNodeWithItem(movedId)).not.toBeNull();
    expect(r.multiplex.findNodeWithItem(occupantId)).toBeNull();
  });

  it('happy path: a rename onto a name taken in another folder: the overwritten note\'s tab follows to the renamed note', async () => {
    const r: Rig = await rig({ '/vault/a/old.md': 'renamed\n', '/vault/b/n.md': 'occupant\n' });
    const id: string = r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md');
    await r.synth.cmd.rename('old', 'n');
    await followLanded(r, '/vault/b/n.md', '/vault/a/n.md');
    expect(notes(r)).toStrictEqual({ '/vault/a/n.md': 'renamed\n' });
    expect(r.doc(id)).toMatchObject({ path: '/vault/a/n.md', filename: 'n.md', mkdn: 'renamed\n', isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
  });

  it('happy path: a rename onto a taken name while the overwritten note\'s tab is the active one: the renamed note\'s tab becomes the active, focused tab', async () => {
    const r: Rig = await rig({ '/vault/a/old.md': 'renamed\n', '/vault/b/n.md': 'occupant\n', '/vault/b/other.md': 'other\n' });
    const renamedId: string = r.open('/vault/a/old.md');
    r.open('/vault/b/other.md');
    const occupantId: string = r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md');
    await r.synth.cmd.rename('old', 'n');
    await followLanded(r, '/vault/b/n.md', '/vault/a/n.md');
    expect(r.doc(renamedId)).toMatchObject({ path: '/vault/a/n.md', mkdn: 'renamed\n' });
    expect(r.multiplex.findNodeWithItem(occupantId)).toBeNull();
    expect(r.multiplex.findNode(r.pane)?.activeItemId).toBe(renamedId);
    expect(get(r.activeNodeId)).toBe(r.pane);
    expect(get(r.activeNodeIdWithEditor)).toBe(r.pane);
  });

  it('happy path: when the renamed note\'s tab sits in another pane, it becomes active there and that pane takes focus', async () => {
    const r: Rig = await rig({ '/vault/a/old.md': 'renamed\n', '/vault/b/n.md': 'occupant\n', '/vault/b/other.md': 'other\n' });
    const other: string = r.multiplex.splitNode(r.pane, 'vertical') as string;
    const renamedId: string = r.open('/vault/a/old.md', other);
    r.open('/vault/b/other.md');
    r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md');
    await r.synth.cmd.rename('old', 'n');
    await followLanded(r, '/vault/b/n.md', '/vault/a/n.md');
    expect(r.multiplex.findNode(other)?.activeItemId).toBe(renamedId);
    expect(get(r.activeNodeId)).toBe(other);
    expect(get(r.activeNodeIdWithEditor)).toBe(other);
  });

  it('happy path: the overwritten note\'s closed tab leaves no doc behind: the session snapshot holds no entry on the gone file, and reopen brings no tab back on it', async () => {
    const r: Rig = await rig({ '/vault/a/old.md': 'renamed\n', '/vault/b/n.md': 'occupant\n' });
    const renamedId: string = r.open('/vault/a/old.md');
    const occupantId: string = r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md');
    await r.synth.cmd.rename('old', 'n');
    await followLanded(r, '/vault/b/n.md', '/vault/a/n.md');
    expect(r.multiplex.findNodeWithItem(occupantId)).toBeNull();
    expect(r.doc(occupantId)).toBeUndefined();
    expect(r.multiplex.reopenLastClosed()).toBeNull();
    await r.documents.persist('/cfg');
    const snapshot: Record<string, MkdnDoc> = JSON.parse(r.files.get('/cfg/documents.json') as string);
    expect(Object.keys(snapshot)).toEqual([renamedId]);
  });

  it('edge case: when the overwritten note\'s tab was not the active one, the active tab and the focused pane stay as they were', async () => {
    const r: Rig = await rig({ '/vault/a/old.md': 'renamed\n', '/vault/b/n.md': 'occupant\n', '/vault/b/other.md': 'other\n' });
    r.open('/vault/a/old.md');
    r.open('/vault/b/n.md');
    const otherId: string = r.open('/vault/b/other.md');
    await overwrite(r, '/vault/b/n.md');
    await r.synth.cmd.rename('old', 'n');
    await followLanded(r, '/vault/b/n.md', '/vault/a/n.md');
    expect(r.multiplex.findNode(r.pane)?.activeItemId).toBe(otherId);
    expect(get(r.activeNodeId)).toBe(r.pane);
    expect(get(r.activeNodeIdWithEditor)).toBe(r.pane);
  });

  it('happy path: a new note under the taken name: the overwritten note\'s tab shows the new note', async () => {
    const r: Rig = await rig({ '/vault/b/n.md': 'occupant\n' });
    const id: string = r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md');
    const created: { uri: string } = await r.synth.cmd.add('n');
    await followLanded(r, '/vault/b/n.md', created.uri);
    expect(r.doc(id)).toMatchObject({ path: created.uri, mkdn: r.files.get(created.uri), isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
  });

  it('happy path: a file copied in from outside the app: the overwritten note\'s tab shows the copy', async () => {
    const r: Rig = await rig({ '/vault/b/n.md': 'occupant\n', '/vault/b/.keep': '' });
    const id: string = r.open('/vault/b/n.md');
    await overwrite(r, '/vault/b/n.md', 'uri');
    const bytes: Uint8Array = new TextEncoder().encode('copied\n');
    expect(await copyToDisk(r.fs, createMemPath(), (): FileSystemNode => vaultTree(r), '/vault/b', 'n.md', bytes)).toEqual({ newPath: '/vault/b/n.md' });
    await followLanded(r, '/vault/b/n.md', '/vault/b/n.md');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b/n.md', mkdn: 'copied\n', isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
  });

  // a folder dragged over a folder of the same name: settleDropConflict overwrites the folder, lands the move, then follows
  async function overwriteFolderMove(r: Rig, source: string, folder: string): Promise<void> {
    const occupant: string = `${folder}/${twine.basename(source)}`;
    const remove = createOverwrite(
      r.synth,
      (title: string): void => { r.told.push(title); },
      (gone: { existingUri: string }): void => { r.documents.markDeletedByPath(gone.existingUri); },
    );
    expect(await remove({ filename: twine.basename(occupant), existingUri: occupant, folder: true }, { as: 'uri' })).toBe(true);
    expect(await moveOnDisk(treeFs(r), createMemPath(), (): FileSystemNode => vaultTree(r), source, folder)).toEqual({ newPath: occupant });
    await followLanded(r, occupant, occupant);
  }

  it('happy path: a folder dragged over a folder of the same name: the tabs inside follow to the same files in the moved folder', async () => {
    const r: Rig = await rig({ '/vault/a/box/in.md': 'moved\n', '/vault/b/box/in.md': 'occupant\n', '/vault/b/.keep': '' });
    const id: string = r.open('/vault/b/box/in.md');
    await overwriteFolderMove(r, '/vault/a/box', '/vault/b');
    expect(r.trash.get('/vault/b/box/in.md')).toBe('occupant\n');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b/box/in.md', mkdn: 'moved\n', isDirty: false });
    expect(r.doc(id).isDeleted).toBeFalsy();
    expect(r.told).toEqual([]);
  });

  it('edge case: a tab inside the overwritten folder on a file the moved folder lacks stays flagged deleted', async () => {
    const r: Rig = await rig({ '/vault/a/box/in.md': 'moved\n', '/vault/b/box/only.md': 'old only\n', '/vault/b/.keep': '' });
    const id: string = r.open('/vault/b/box/only.md');
    await overwriteFolderMove(r, '/vault/a/box', '/vault/b');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b/box/only.md', mkdn: 'old only\n', isDeleted: true });
    expect(r.told).toEqual([]);
  });

  it('happy path: when a file in the moved folder had its own tab, the overwritten tab on that path closes', async () => {
    const r: Rig = await rig({ '/vault/a/box/in.md': 'moved\n', '/vault/b/box/in.md': 'occupant\n', '/vault/b/.keep': '' });
    const movedId: string = r.open('/vault/a/box/in.md');
    const occupantId: string = r.open('/vault/b/box/in.md');
    await overwriteFolderMove(r, '/vault/a/box', '/vault/b');
    expect(r.doc(movedId)).toMatchObject({ path: '/vault/b/box/in.md', mkdn: 'moved\n' });
    expect(r.multiplex.findNodeWithItem(movedId)).not.toBeNull();
    expect(r.multiplex.findNodeWithItem(occupantId)).toBeNull();
  });

});

// ================================================================== session restore (documents.json)

describe('restoring a session keeps the unsaved buffers it persisted', () => {

  // the quit path persists documents.json with any buffer a failed save or a conflict left dirty
  function snapshot(mkdn: string, extra: Partial<MkdnDoc> = {}): string {
    return JSON.stringify({
      x: { path: '/vault/a.md', filename: 'a.md', mkdn, base: 'disk\n', isDirty: true, lastModified: 0, lastSaved: 0, ...extra },
    });
  }

  it('a dirty buffer in the snapshot survives hydrate', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'disk\n', '/cfg/documents.json': snapshot('UNSAVED\n') });
    await r.documents.hydrate('/cfg');
    expect(r.doc('x').mkdn).toBe('UNSAVED\n');
  });

  it('a conflicted buffer in the snapshot survives hydrate', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'disk\n', '/cfg/documents.json': snapshot('MINE\n', { isConflicted: true }) });
    await r.documents.hydrate('/cfg');
    expect(r.doc('x').mkdn).toBe('MINE\n');
  });

});

// ================================================================== echo guard

describe('the echo guard drops only our own writes, never an external one', () => {

  it('an external revert to bytes the app wrote EARLIER reaches the index', async () => {
    vi.useFakeTimers();
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'A2\n');
    await r.documents.save(id);
    r.documents.updateMkdn(id, 'B\n');
    await r.documents.save(id);
    vi.advanceTimersByTime(5_000);                 // past the path TTL
    r.files.set('/vault/a.md', 'A2\n');            // git checkout / the CLI restores the earlier save
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/a.md' }]);
    expect(r.synth.caudex.fileContents()['/vault/a.md']).toBe('A2\n');
  });

  it('an external revert to bytes the app wrote EARLIER refreshes the clean open doc', async () => {
    vi.useFakeTimers();
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'A2\n');
    await r.documents.save(id);
    r.documents.updateMkdn(id, 'B\n');
    await r.documents.save(id);
    vi.advanceTimersByTime(5_000);
    r.files.set('/vault/a.md', 'A2\n');
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/a.md' }]);
    expect(r.doc(id).mkdn).toBe('A2\n');
  });

});

// ================================================================== external rename / trash (watcher)

/**
 * a vanished path as the watcher reports it: notify sends a rename (Finder, `mv`, the CLI)
 * or a move to the Finder trash as Modify(Name(..)), so it arrives as "modify", never "remove"
 */
interface VanishCase {
  shape: string;
  events: synthesis.WatchEvent[];
  act(r: Rig): void;
}

const VANISH_CASES: VanishCase[] = [
  {
    shape: 'an external rename (modify old + modify new)',
    events: [{ type: 'modify', path: '/vault/a.md' }, { type: 'modify', path: '/vault/sub/b.md' }],
    act: (r: Rig): void => {
      r.files.set('/vault/sub/b.md', r.files.get('/vault/a.md') as string);
      r.files.delete('/vault/a.md');
    },
  },
  {
    shape: 'a move to the Finder trash (modify old only)',
    events: [{ type: 'modify', path: '/vault/a.md' }],
    act: (r: Rig): void => { r.files.delete('/vault/a.md'); },
  },
];

describe('a file that vanished behind the app leaves the index and open docs', () => {

  for (const c of VANISH_CASES) {
    it(`${c.shape}: the index forgets the vanished path`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      c.act(r);
      await r.synth.file.handleExternalChanges(c.events);
      expect(r.synth.caudex.describeRef('a').uri).toBeNull();
    });

    it(`${c.shape}: the open doc at the vanished path is marked deleted`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = r.open('/vault/a.md');
      c.act(r);
      await r.synth.file.handleExternalChanges(c.events);
      expect(r.doc(id).isDeleted).toBe(true);
    });
  }

  it('media gone from disk (modify old only) leaves the index', async () => {
    const r: Rig = await rig({ '/vault/pic.png': 'bytes', '/vault/a.md': '![[pic.png]]\n' });
    r.files.delete('/vault/pic.png');
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/pic.png' }]);
    expect(r.synth.caudex.describeRef('pic.png').uri).toBeNull();
  });

});

// ================================================================== atomic writes (the Tauri host)

describe('a failed save never leaves a truncated file (file-ops over host/tauri-env)', () => {

  // the Rust write_text_path opens with truncate and writes in place (src-tauri/src/fs_ops/write.rs
  // write_in), so the model below truncates first, then fails the bytes, the way ENOSPC or a
  // crash mid-write does. The save goes
  // through synth-core's composed file ops, which write a temp and rename it over.
  it('the prior bytes survive a write that fails midway', async () => {
    const disk: Map<string, string> = new Map([
      ['/vault/config.toml', CONFIG_TOML],
      ['/vault/a.md', 'precious\n'],
    ]);
    let failNext: boolean = false;
    vi.resetModules();
    vi.doMock('@tauri-apps/plugin-fs', () => ({
      readDir: vi.fn(),
      readTextFile: vi.fn(async (p: string): Promise<string> => {
        if (!disk.has(p)) throw new Error(`ENOENT: ${p}`);
        return disk.get(p) as string;
      }),
      exists: vi.fn(async (p: string): Promise<boolean> => disk.has(p)),
    }));
    vi.doMock('@tauri-apps/api/path', () => ({
      dirname: vi.fn(async (p: string): Promise<string> => p.slice(0, p.lastIndexOf('/'))),
      basename: vi.fn(async (p: string): Promise<string> => p.slice(p.lastIndexOf('/') + 1)),
      join: vi.fn(async (...parts: string[]): Promise<string> => parts.filter(Boolean).join('/')),
    }));
    vi.doMock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn(), open: vi.fn() }));
    vi.doMock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn() }));
    vi.doMock('@tauri-apps/api/core', () => ({
      invoke: vi.fn(async (cmd: string, args: { path?: string; contents?: string; from?: string; to?: string; replace?: boolean; folders?: string[]; paths?: string[] }): Promise<unknown> => {
        switch (cmd) {
          // a write and its folder ride the app's commands
          case 'write_text_path':
            disk.set(args.path as string, '');
            if (failNext) { failNext = false; throw new Error('ENOSPC: no space left on device'); }
            disk.set(args.path as string, args.contents as string);
            return undefined;
          case 'create_dir_path':
            return undefined;
          // the rename an atomic write lands with, and its temp cleanup, ride the app's commands
          case 'rename_path':
            if (!args.from || !disk.has(args.from)) throw new Error(`ENOENT: ${args.from}`);
            if (!args.replace && args.to !== args.from && disk.has(args.to as string)) throw new Error(`EEXIST: ${args.to}`);
            disk.set(args.to as string, disk.get(args.from) as string);
            disk.delete(args.from);
            return undefined;
          case 'remove_path':
            disk.delete(args.path as string);
            return undefined;
          case 'list_dir_entries':
            return {
              entries: [...disk.keys()].map((p: string) => ({ path: p, name: twine.basename(p), is_folder: false })),
              skipped_symlinks: 0,
            };
          case 'list_vault_level':
            return {
              files: Object.fromEntries([...disk.keys()]
              .filter((p: string) => (args.folders ?? []).includes(twine.dirname(p)))
              .map((p: string) => [p, 1])),
              folders: [],
              skipped_symlinks: 0,
            };
          case 'read_vault_texts':
            return Object.fromEntries((args.paths ?? []).map((p: string) => [p, disk.get(p) as string]));
          case 'file_stat':
            if (!args.path || !disk.has(args.path)) throw new Error(`ENOENT: ${args.path}`);
            return { mtime: 1, is_folder: false, is_symlink: false, mode: 0o644, readonly: false };
          default:
            throw new Error(`unmodeled invoke: ${cmd}`);
        }
      }),
    }));
    vi.doMock('$lib/watch/tauri-watch', () => ({ tauriWatch: undefined }));
    const { tauriPlatform } = await import('$lib/host/tauri-env');
    const synth: synthesis.Synth = synthesis.compose(
      { io: { fs: tauriPlatform.fs, path: tauriPlatform.path }, parse: createInlineParseBackend() },
      { getVaultPath: (): string => '/vault' },
    );
    await synth.config.load('/vault');
    await synth.build();

    failNext = true;
    await expect(synth.file.update('/vault/a.md', 'new\n', { verbatim: true })).rejects.toThrow(/ENOSPC/);
    expect(disk.get('/vault/a.md')).toBe('precious\n');
    expect([...disk.keys()].filter((p: string) => p.endsWith('.tmp'))).toStrictEqual([]);
    vi.resetModules();
  });

});

// ================================================================== writes that skip synth-core

// "Save As…" on a deleted file's tab: a copy saved INTO the vault is a new note, so it goes
// through file ops (marked write, index add, atomic) like every other note create
describe('a Save-As copy into the vault lands through file ops', () => {

  const ask = (): CloseGuardConfirm => ({ ask: vi.fn(async (): Promise<string> => 'save') });
  const platformFor = (r: Rig, savePath: string): CloseGuardPlatform => ({
    fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
    dialog: { save: vi.fn(async (): Promise<string> => savePath) },
  });

  it('the copy resolves in the index right after the save', async () => {
    const r: Rig = await rig({});
    const ok: boolean = await confirmCloseDeleted(
      { filename: 'gone', isDeleted: true, mkdn: 'kept\n' }, ask(), platformFor(r, '/vault/copy.md'),
      { root: '/vault', create: r.synth.file.create });
    expect(ok).toBe(true);
    expect(r.files.get('/vault/copy.md')).toBe('kept\n');
    expect(r.synth.caudex.describeRef('copy').uri).toBe('/vault/copy.md');
  });

  it('EDGE: a copy saved outside the vault is a plain write (the user\'s own place)', async () => {
    const r: Rig = await rig({});
    await confirmCloseDeleted(
      { filename: 'gone', isDeleted: true, mkdn: 'kept\n' }, ask(), platformFor(r, '/elsewhere/copy.md'),
      { root: '/vault', create: r.synth.file.create });
    expect(r.files.get('/elsewhere/copy.md')).toBe('kept\n');
  });

  it('FAILURE: a refused create rejects with its message and keeps the tab', async () => {
    const r: Rig = await rig({});
    const create = vi.fn(async (): Promise<void> => { throw new Error('ENOSPC: no space left on device'); });
    await expect(confirmCloseDeleted(
      { filename: 'gone', isDeleted: true, mkdn: 'kept\n' }, ask(), platformFor(r, '/vault/copy.md'), { root: '/vault', create },
    )).rejects.toThrow('ENOSPC');
  });

  it('FAILURE: a copy onto an existing vault file refuses, and that file keeps its bytes', async () => {
    const r: Rig = await rig({ '/vault/taken.md': 'taken\n' });
    await expect(confirmCloseDeleted(
      { filename: 'gone', isDeleted: true, mkdn: 'kept\n' }, ask(), platformFor(r, '/vault/taken.md'),
      { root: '/vault', create: r.synth.file.create },
    )).rejects.toThrow(synthesis.DuplicateFilenameError);
    expect(r.files.get('/vault/taken.md')).toBe('taken\n');
  });

});

// Cmd+S on a tab flagged deleted: the store's save has no file to write into, so the save is
// the same Save-As copy the close guard offers. A copy inside the vault is a note, and the tab
// becomes it: the copy's path, not flagged deleted, clean, dirty again on typing as any note is.
// A copy outside the vault leaves the tab on the gone file, flagged deleted, holding its text
describe('Cmd+S on a tab flagged deleted saves a copy', () => {

  const vaultOf = (r: Rig): CloseGuardVault => ({ root: '/vault', create: r.synth.file.create });
  const platformFor = (r: Rig, savePath: string | null): CloseGuardPlatform => ({
    fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
    dialog: { save: vi.fn(async (): Promise<string | null> => savePath) },
  });

  /** a.md open, then gone from disk behind the app (the watcher flags the tab), then typed in */
  async function deletedTab(r: Rig): Promise<string> {
    const id: string = r.open('/vault/a.md');
    r.files.delete('/vault/a.md');
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/a.md' }]);
    r.documents.updateMkdn(id, 'typed after the delete\n');
    return id;
  }

  it('the save asks for a location and the copy lands through file ops: it resolves in the index', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    const platform: CloseGuardPlatform = platformFor(r, '/vault/copy.md');
    await saveTab(id, closeGuardDocs(r.documents), platform, vaultOf(r));
    expect(platform.dialog.save).toHaveBeenCalledOnce();
    expect(r.files.get('/vault/copy.md')).toBe('typed after the delete\n');
    expect(r.synth.caudex.describeRef('copy').uri).toBe('/vault/copy.md');
  });

  it('the tab becomes the copy: its path, not flagged deleted, its text in place; the deleted file is not recreated', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    expect(r.doc(id)).toMatchObject({ path: '/vault/copy.md', filename: 'copy.md', isDeleted: false, mkdn: 'typed after the delete\n' });
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

  it('EDGE: a copy outside the vault leaves the tab on the gone file, flagged deleted, its text in place; the deleted file is not recreated', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    expect(r.files.get('/elsewhere/copy.md')).toBe('typed after the delete\n');
    expect(r.doc(id)).toMatchObject({ path: '/vault/a.md', isDeleted: true, mkdn: 'typed after the delete\n' });
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

  it('EDGE: a cancelled picker writes nothing and changes nothing', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    const before: string[] = [...r.files.keys()];
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, null), vaultOf(r));
    expect(r.files.has('/vault/a.md')).toBe(false);
    expect([...r.files.keys()]).toStrictEqual(before);
    expect(r.doc(id)).toMatchObject({ isDeleted: true, isDirty: true, mkdn: 'typed after the delete\n' });
    expect(r.told).toStrictEqual([]);
  });

  it('after the copy the tab stays open as the copy, clean, based on the copied text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
    expect(r.doc(id)).toMatchObject({
      path: '/vault/copy.md', isDeleted: false, isDirty: false, mkdn: 'typed after the delete\n', base: 'typed after the delete\n',
    });
    expect(r.doc(id).isCopied).toBeUndefined();
  });

  it('EDGE: after a copy outside the vault the tab stays open on the gone file, flagged deleted, clean, based on the copied text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
    expect(r.doc(id)).toMatchObject({
      path: '/vault/a.md', isDeleted: true, isDirty: false, mkdn: 'typed after the delete\n', base: 'typed after the delete\n',
    });
  });

  it('typing after the copy makes the tab dirty on the copy, as on any note', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    r.documents.updateMkdn(id, 'typed after the delete\n'
                             + 'and after the copy\n');
    expect(r.doc(id)).toMatchObject({ path: '/vault/copy.md', isDeleted: false, isDirty: true });
  });

  it('EDGE: typing after a copy outside the vault makes the tab dirty again on the gone file', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    r.documents.updateMkdn(id, 'typed after the delete\n'
                             + 'and after the copy\n');
    expect(r.doc(id)).toMatchObject({ isDeleted: true, isDirty: true });
  });

  /** the picker answering `savePath`, with text typed into the tab while it was open */
  const typingPlatform = (r: Rig, id: string, savePath: string): CloseGuardPlatform => ({
    fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
    dialog: {
      save: vi.fn(async (): Promise<string | null> => {
        r.documents.updateMkdn(id, 'typed after the delete\n'
                                 + 'and while the picker was open\n');
        return savePath;
      }),
    },
  });

  it('EDGE: text typed while the picker is open stays unsaved: the copy holds the text the save started from, and the tab is dirty on the copy', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), typingPlatform(r, id, '/vault/copy.md'), vaultOf(r));
    expect(r.files.get('/vault/copy.md')).toBe('typed after the delete\n');
    expect(r.doc(id)).toMatchObject({
      path: '/vault/copy.md',
      isDeleted: false,
      isDirty: true,
      mkdn: 'typed after the delete\n'
          + 'and while the picker was open\n',
      base: 'typed after the delete\n',
    });
  });

  it('EDGE: text typed while the picker is open, the copy outside the vault: the copy holds the text the save started from, and the tab is dirty on the gone file', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), typingPlatform(r, id, '/elsewhere/copy.md'), vaultOf(r));
    expect(r.files.get('/elsewhere/copy.md')).toBe('typed after the delete\n');
    expect(r.doc(id)).toMatchObject({
      isDeleted: true,
      isDirty: true,
      mkdn: 'typed after the delete\n'
          + 'and while the picker was open\n',
      base: 'typed after the delete\n',
    });
  });

  it('FAILURE: a refused copy leaves the tab dirty on the base it had', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/taken.md': 'taken\n' });
    const id: string = await deletedTab(r);
    await expect(saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/taken.md'), vaultOf(r)))
      .rejects.toThrow(synthesis.DuplicateFilenameError);
    expect(r.doc(id)).toMatchObject({ isDeleted: true, isDirty: true, base: 'a\n' });
  });

  it('a live tab saves to its own file as before, and no picker opens', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'a edited\n');
    const platform: CloseGuardPlatform = {
      fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
      dialog: { save: vi.fn(async (): Promise<string | null> => { throw new Error('a live file must not open Save As'); }) },
    };
    await saveTab(id, closeGuardDocs(r.documents), platform, vaultOf(r));
    expect(r.files.get('/vault/a.md')).toBe('a edited\n');
    expect(r.doc(id).isDirty).toBe(false);
  });

  it('FAILURE: a copy onto an existing vault file refuses, that file keeps its bytes, and the tab keeps its text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n', '/vault/taken.md': 'taken\n' });
    const id: string = await deletedTab(r);
    await expect(saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/taken.md'), vaultOf(r)))
      .rejects.toThrow(synthesis.DuplicateFilenameError);
    expect(r.files.get('/vault/taken.md')).toBe('taken\n');
    expect(r.doc(id).mkdn).toBe('typed after the delete\n');
  });

  it('after the copy, closing the tab asks nothing and closes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    const confirm: CloseGuardConfirm = {
      ask: vi.fn(async (): Promise<string> => { throw new Error('a tab whose text is saved in a copy must not ask'); }),
    };
    expect(await confirmCloseDeleted(r.doc(id), confirm, platformFor(r, null), vaultOf(r))).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('EDGE: after a copy outside the vault, closing the tab asks nothing: its text is saved in the copy', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    const confirm: CloseGuardConfirm = {
      ask: vi.fn(async (): Promise<string> => { throw new Error('a tab whose text is saved in a copy must not ask'); }),
    };
    expect(await confirmCloseDeleted(r.doc(id), confirm, platformFor(r, null), vaultOf(r))).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('after the copy plus an edit, the gone-file guard asks nothing: the tab is a live note, its edits are the unsaved-edits guard\'s', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    r.documents.updateMkdn(id, 'typed after the delete\n'
                             + 'and after the copy\n');
    const confirm: CloseGuardConfirm = { ask: vi.fn(async (): Promise<string> => 'cancel') };
    expect(await confirmCloseDeleted(r.doc(id), confirm, platformFor(r, null), vaultOf(r))).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(r.doc(id)).toMatchObject({ path: '/vault/copy.md', isDeleted: false, isDirty: true });
  });

  it('EDGE: after a copy outside the vault plus an edit, closing the tab asks again', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    r.documents.updateMkdn(id, 'typed after the delete\n'
                             + 'and after the copy\n');
    const confirm: CloseGuardConfirm = { ask: vi.fn(async (): Promise<string> => 'cancel') };
    expect(await confirmCloseDeleted(r.doc(id), confirm, platformFor(r, null), vaultOf(r))).toBe(false);
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('a clean tab flagged deleted with no copy still asks: it may hold the only copy of a file deleted for good', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = r.open('/vault/a.md');
    r.files.delete('/vault/a.md');
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/a.md' }]);
    expect(r.doc(id)).toMatchObject({ isDeleted: true, isDirty: false });
    const confirm: CloseGuardConfirm = { ask: vi.fn(async (): Promise<string> => 'cancel') };
    expect(await confirmCloseDeleted(r.doc(id), confirm, platformFor(r, null), vaultOf(r))).toBe(false);
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  /** the documents store of the next launch, hydrated from the snapshot the rig persisted at /cfg */
  async function restarted(r: Rig): Promise<DocumentsStore> {
    await r.documents.persist('/cfg');
    const next: DocumentsStore = createDocumentsStore(
      { fs: r.fs, path: createMemPath() } as unknown as PlatformAdapter, (t: string): void => { r.told.push(t); });
    next.setFileWrite(r.synth.file.update);
    next.setFileRead((uri: string): Promise<{ content: string }> => r.synth.cmd.read(uri, { as: 'uri' }));
    await next.hydrate('/cfg');
    return next;
  }

  it('after the copy, a session snapshot and a restart restore the tab as the copy, closing without asking', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/vault/copy.md'), vaultOf(r));
    const next: DocumentsStore = await restarted(r);
    const confirm: CloseGuardConfirm = {
      ask: vi.fn(async (): Promise<string> => { throw new Error('a live, saved note must not ask'); }),
    };
    expect(get(next)[id]).toMatchObject({ path: '/vault/copy.md', isDeleted: false, isDirty: false, mkdn: 'typed after the delete\n' });
    expect(await confirmCloseDeleted(get(next)[id], confirm, platformFor(r, null), vaultOf(r))).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(r.told).toStrictEqual([]);
  });

  it('EDGE: after a copy outside the vault, a session snapshot and a restart restore the tab on the gone file, closing without asking', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'a\n' });
    const id: string = await deletedTab(r);
    await saveTab(id, closeGuardDocs(r.documents), platformFor(r, '/elsewhere/copy.md'), vaultOf(r));
    const next: DocumentsStore = await restarted(r);
    const confirm: CloseGuardConfirm = {
      ask: vi.fn(async (): Promise<string> => { throw new Error('a tab whose text is saved in a copy must not ask'); }),
    };
    expect(get(next)[id]).toMatchObject({ isDeleted: true, mkdn: 'typed after the delete\n' });
    expect(await confirmCloseDeleted(get(next)[id], confirm, platformFor(r, null), vaultOf(r))).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(r.told).toStrictEqual([]);
  });

});

// the app's own .tendr json (settings, open documents, layout) lands through synth's raw
// write, as init.ts binds it: a crash or full disk mid-write must leave the last good file,
// never a truncated one that the next launch reads as broken
describe('a failed app-state write never leaves a truncated .tendr file', () => {

  const CONFIG: string = '/vault/.tendr';

  // a full disk: every write truncates its file, then fails, as plugin-fs truncates then writes
  // in place (see the file-ops case above); `writes` records each path a write was tried at
  function truncatingPlatform(disk: Map<string, string>, writes: string[]): PlatformAdapter {
    const stat = async (p: string): Promise<FileStat> => {
      if (!disk.has(p)) throw new Error(`ENOENT: ${p}`);
      return { mtime: 1, isFolder: false, isSymlink: false, mode: 0o644, readonly: false };
    };
    return {
      path: createMemPath(),
      fs: {
        readTextFile: async (p: string): Promise<string> => {
          if (!disk.has(p)) throw new Error(`ENOENT: ${p}`);
          return disk.get(p) as string;
        },
        writeTextFile: async (p: string): Promise<void> => {
          writes.push(p);
          disk.set(p, '');
          throw new Error('ENOSPC: no space left on device');
        },
        createDir: async (): Promise<void> => {},
        renameFile: async (o: string, n: string, opts: { replace: boolean }): Promise<void> => {
          if (!disk.has(o)) throw new Error(`ENOENT: ${o}`);
          if (!opts.replace && n !== o && disk.has(n)) throw new Error(`EEXIST: ${n}`);
          disk.set(n, disk.get(o) as string);
          disk.delete(o);
        },
        removeFile: async (p: string): Promise<void> => { disk.delete(p); },
        exists: async (p: string): Promise<boolean> => disk.has(p),
        stat,
      },
    } as unknown as PlatformAdapter;
  }

  interface AppStateCase {
    name: string;
    file: string;
    write(platform: PlatformAdapter): Promise<unknown>;
  }

  const standing = (): StandingFailure => ({ fail: vi.fn(), clear: vi.fn() });

  // synth's raw write over the same disk, as init.ts binds it into the stores
  function rawWrite(p: PlatformAdapter): synthesis.Synth['file']['write'] {
    return synthesis.compose({ io: p, parse: createInlineParseBackend() }, { getVaultPath: (): string => '/vault' }).file.write;
  }

  // the state-file keeper settings.json and multiplex.json go through, as init.ts builds it;
  // the app reads a file before it saves it, so each case loads first
  function filesOver(p: PlatformAdapter): StateFiles {
    const files: StateFiles = createStateFiles({
      exists: (path: string): Promise<boolean> => p.fs.exists(path),
      readTextFile: (path: string): Promise<string> => p.fs.readTextFile(path),
    });
    files.setWrite(rawWrite(p));
    return files;
  }

  const APP_STATE_CASES: AppStateCase[] = [
    {
      name: 'settings.json (settings.save)',
      file: `${CONFIG}/settings.json`,
      write: async (p: PlatformAdapter): Promise<unknown> => {
        const settings = createSettingsStore(p, standing(), vi.fn(), vi.fn(), filesOver(p));
        await settings.load(CONFIG);
        return settings.save(CONFIG);
      },
    },
    {
      name: 'settings.json (settings.persistTo)',
      file: `${CONFIG}/settings.json`,
      write: async (p: PlatformAdapter): Promise<unknown> => {
        const settings = createSettingsStore(p, standing(), vi.fn(), vi.fn(), filesOver(p));
        await settings.load(CONFIG);
        return settings.persistTo(CONFIG);
      },
    },
    {
      name: 'documents.json (documents.persist)',
      file: `${CONFIG}/documents.json`,
      write: (p: PlatformAdapter): Promise<unknown> => {
        const documents = createDocumentsStore(p, vi.fn());
        documents.setStateWrite(rawWrite(p));
        return documents.persist(CONFIG);
      },
    },
    {
      name: 'multiplex.json (layout storage write)',
      file: `${CONFIG}/multiplex.json`,
      write: async (p: PlatformAdapter): Promise<unknown> => {
        const storage = createFsStorage(p, CONFIG, standing(), filesOver(p));
        await storage.read();
        return storage.write({ layout: 'new' });
      },
    },
  ];

  it.each(APP_STATE_CASES)('FAILURE: the last good $name survives a write that fails midway', async ({ file, write }) => {
    const disk: Map<string, string> = new Map([[file, '{"last":"good"}']]);
    const writes: string[] = [];
    await write(truncatingPlatform(disk, writes)).catch((): void => { /* failure surfacing is pinned in each store's spec */ });
    // the write was tried, at a sibling of the file, never the file itself
    expect(writes).toHaveLength(1);
    expect(twine.dirname(writes[0])).toBe(twine.dirname(file));
    expect(writes[0]).not.toBe(file);
    expect(disk.get(file)).toBe('{"last":"good"}');
    expect([...disk.keys()].filter((p: string): boolean => p !== file)).toStrictEqual([]);
  });

});

// ================================================================== an agent edits the vault while tendr is open

// The guarantee on the tend landing page: tendr picks up external changes and never
// overwrites unsaved work. Only "Keep yours" on the conflict banner may land the buffer
// over an external change. The watcher hands its batches to handleExternalChanges.

const MINE: string = 'MINE\n';
const EXTERNAL: string = 'EXTERNAL\n';

/** vault file paths written or renamed onto from now on (atomic writes land via a rename) */
function recordVaultWrites(r: Rig): string[] {
  const seen: string[] = [];
  const write: MemFs['writeTextFile'] = r.fs.writeTextFile;
  const rename: MemFs['renameFile'] = r.fs.renameFile;
  r.fs.writeTextFile = async (p: string, c: string): Promise<void> => {
    if (p.startsWith('/vault/')) seen.push(p);
    return write(p, c);
  };
  r.fs.renameFile = async (from: string, to: string, opts: { replace: boolean }): Promise<void> => {
    if (to.startsWith('/vault/')) seen.push(to);
    return rename(from, to, opts);
  };
  return seen;
}

/** an external tool rewrites a vault file and the watcher reports it */
async function externalWrite(r: Rig, path: string, content: string): Promise<void> {
  r.files.set(path, content);
  await r.synth.file.handleExternalChanges([{ type: 'modify', path }]);
}

/** a.md open with unsaved edits, then an external write lands under it */
async function dirtyThenExternal(r: Rig): Promise<string> {
  const id: string = r.open('/vault/a.md');
  r.documents.updateMkdn(id, MINE);
  await externalWrite(r, '/vault/a.md', EXTERNAL);
  return id;
}

function bannerFor(r: Rig, id: string): boolean {
  return get(r.conflicts).some((c: FileConflict): boolean => c.itemId === id);
}

/** the conflict banner's actions, as Editor.svelte builds them over the app's stores */
function conflictActions(r: Rig): ConflictActions {
  return createConflictActions({
    documents: r.documents,
    read: (uri: string): Promise<{ content: string }> => r.synth.cmd.read(uri, { as: 'uri' }),
    stat: r.fs.stat,
    conflicts: r.conflicts,
    fail: (title: string): void => { r.told.push(title); },
  });
}

function dismissConflict(r: Rig, id: string): void {
  conflictActions(r).dismissConflict(id);
}

function reloadFromDisk(r: Rig, id: string): Promise<void> {
  return conflictActions(r).reloadFromDisk(id);
}

function keepLocal(r: Rig, id: string): Promise<void> {
  return conflictActions(r).keepLocal(id);
}

describe('an external change to a CLEAN open doc is picked up', () => {

  it('the buffer refreshes to the external bytes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    await externalWrite(r, '/vault/a.md', EXTERNAL);
    expect(r.doc(id).mkdn).toBe(EXTERNAL);
  });

  it('no conflict banner is raised', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    await externalWrite(r, '/vault/a.md', EXTERNAL);
    expect(bannerFor(r, id)).toBe(false);
  });

  it('nothing is written back to disk afterwards (no echo)', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    r.open('/vault/a.md');
    await externalWrite(r, '/vault/a.md', EXTERNAL);
    const writes: string[] = recordVaultWrites(r);
    await r.documents.flushAll();
    expect(writes).toStrictEqual([]);
  });

});

describe('an external change to a DIRTY open doc raises a conflict and leaves the buffer unsaved', () => {

  it('the conflict banner is raised for the tab', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    expect(bannerFor(r, id)).toBe(true);
  });

  it('the buffer keeps the user\'s text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    expect(r.doc(id).mkdn).toBe(MINE);
  });

  it('the disk keeps the external bytes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    await dirtyThenExternal(r);
    expect(r.files.get('/vault/a.md')).toBe(EXTERNAL);
  });

});

/** every path that can write a buffer, run while the conflict is unresolved */
interface SaveDuringConflictCase {
  path: string;
  run(r: Rig, id: string): Promise<void>;
}

const SAVE_DURING_CONFLICT_CASES: SaveDuringConflictCase[] = [
  {
    path: 'an autosave tick',
    run: async (r: Rig, id: string): Promise<void> => {
      vi.useFakeTimers();
      r.documents.scheduleSave(id);
      await vi.advanceTimersByTimeAsync(5_000);
    },
  },
  {
    path: 'two autosave ticks (the retry after the first is refused)',
    run: async (r: Rig, id: string): Promise<void> => {
      vi.useFakeTimers();
      r.documents.scheduleSave(id);
      await vi.advanceTimersByTimeAsync(5_000);
      r.documents.updateMkdn(id, MINE);
      r.documents.scheduleSave(id);
      await vi.advanceTimersByTimeAsync(5_000);
    },
  },
  {
    path: 'an explicit save (Cmd+S)',
    run: async (r: Rig, id: string): Promise<void> => { await r.documents.save(id); },
  },
  {
    path: 'a tab switch (the editor unmount flush)',
    run: async (r: Rig, id: string): Promise<void> => { await r.documents.flush(id); },
  },
  {
    path: 'closing the tab (close guard, then the editor unmount flush)',
    run: async (r: Rig, id: string): Promise<void> => {
      const confirm: CloseGuardConfirm = {
        ask: vi.fn(async (): Promise<string> => { throw new Error('a live file must not prompt'); }),
      };
      const platform: CloseGuardPlatform = {
        fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
        dialog: { save: vi.fn(async (): Promise<string | null> => { throw new Error('a live file must not open Save As'); }) },
      };
      expect(await confirmCloseDeleted(r.doc(id), confirm, platform, { root: '/vault', create: r.synth.file.create })).toBe(true);
      await r.documents.flush(id);
    },
  },
  {
    path: 'a vault switch (flushAll)',
    run: async (r: Rig): Promise<void> => { await r.documents.flushAll(); },
  },
  {
    path: 'a write plan\'s pre-flush (flushForPlan)',
    run: async (r: Rig): Promise<void> => { await r.documents.flushForPlan(); },
  },
  {
    path: 'the window close save (closeSave: flushAll, then documents.json)',
    run: async (r: Rig): Promise<void> => {
      await closeSave({ flushBuffers: r.documents.flushAll, saveSnapshot: (): Promise<void> => r.documents.persist('/cfg') });
    },
  },
  {
    path: 'a session snapshot, then a restart that restores it and flushes',
    run: async (r: Rig): Promise<void> => {
      await r.documents.persist('/cfg');
      const next: DocumentsStore = createDocumentsStore(
        { fs: r.fs, path: createMemPath() } as unknown as PlatformAdapter, (t: string): void => { r.told.push(t); });
      next.setFileWrite(r.synth.file.update);
      next.setFileRead(r.synth.cmd.read);
      await next.hydrate('/cfg');
      await next.flushAll();
    },
  },
];

describe('while a conflict is unresolved, no save path writes the buffer over the external change', () => {

  for (const c of SAVE_DURING_CONFLICT_CASES) {
    it(`${c.path}: the disk keeps the external bytes`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      await c.run(r, id);
      expect(r.files.get('/vault/a.md')).toBe(EXTERNAL);
    });

    it(`${c.path}: the buffer keeps the user's text`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      await c.run(r, id);
      expect(r.doc(id).mkdn).toBe(MINE);
    });
  }

  it('a restored session raises the conflict again on its first save', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await r.documents.persist('/cfg');
    dismissConflict(r, id);                      // the banner store does not survive a restart
    await r.documents.hydrate('/cfg');
    await r.documents.flush(id);
    expect(bannerFor(r, id)).toBe(true);
  });

});

describe('a conflicted doc has one banner entry', () => {

  it('the watcher event and the first refused save raise ONE entry for the tab', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await r.documents.flush(id);
    expect(get(r.conflicts)).toStrictEqual([{ path: '/vault/a.md', itemId: id }]);
  });

  it('EDGE: two tabs on the same conflicted file get one entry each', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const one: string = r.open('/vault/a.md');
    const two: string = r.open('/vault/a.md');
    r.documents.updateMkdn(one, MINE);
    r.documents.updateMkdn(two, MINE);
    await externalWrite(r, '/vault/a.md', EXTERNAL);
    await r.documents.flushAll();
    expect(get(r.conflicts).map((c: FileConflict): string => c.itemId).sort()).toStrictEqual([one, two].sort());
  });

});

describe('"Reload from disk" takes the external version on purpose', () => {

  it('the buffer becomes the external bytes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await reloadFromDisk(r, id);
    expect(r.doc(id).mkdn).toBe(EXTERNAL);
  });

  it('the doc is clean afterwards', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await reloadFromDisk(r, id);
    expect(r.doc(id).isDirty).toBe(false);
  });

  it('the conflict banner clears', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await reloadFromDisk(r, id);
    expect(bannerFor(r, id)).toBe(false);
  });

  it('nothing is written to disk by the reload or a flush after it', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    const writes: string[] = recordVaultWrites(r);
    await reloadFromDisk(r, id);
    await r.documents.flushAll();
    expect(writes).toStrictEqual([]);
  });

});

describe('"Keep yours" lands the buffer on purpose', () => {

  it('the user\'s text lands on disk', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await keepLocal(r, id);
    expect(r.files.get('/vault/a.md')).toBe(MINE);
  });

  it('the conflict banner clears', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await keepLocal(r, id);
    expect(bannerFor(r, id)).toBe(false);
  });

  it('the doc is clean afterwards', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await keepLocal(r, id);
    expect(r.doc(id).isDirty).toBe(false);
  });

  it('later edits save normally (the conflict is settled)', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenExternal(r);
    await keepLocal(r, id);
    r.documents.updateMkdn(id, 'MINE AGAIN\n');
    await r.documents.save(id);
    expect(r.files.get('/vault/a.md')).toBe('MINE AGAIN\n');
  });

});

// ------------------------------------------------------------------ edges

/** a delete arrives as "remove", or as "modify" when the file went to the Finder trash */
const EXTERNAL_DELETE_CASES: { shape: string; type: 'remove' | 'modify' }[] = [
  { shape: 'a "remove" event', type: 'remove' },
  { shape: 'a "modify" event (Finder trash)', type: 'modify' },
];

describe('an external delete of a DIRTY open file keeps the buffer', () => {

  async function dirtyThenDeleted(r: Rig, type: 'remove' | 'modify'): Promise<string> {
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    r.files.delete('/vault/a.md');
    await r.synth.file.handleExternalChanges([{ type, path: '/vault/a.md' }]);
    return id;
  }

  for (const c of EXTERNAL_DELETE_CASES) {
    it(`${c.shape}: the doc is marked deleted (the "File deleted from disk" banner)`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenDeleted(r, c.type);
      expect(r.doc(id).isDeleted).toBe(true);
    });

    it(`${c.shape}: the buffer keeps the user's text`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenDeleted(r, c.type);
      expect(r.doc(id).mkdn).toBe(MINE);
    });

    it(`${c.shape}: a flush does not recreate the deleted file`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      await dirtyThenDeleted(r, c.type);
      await r.documents.flushAll();
      expect(r.files.has('/vault/a.md')).toBe(false);
    });
  }

});

describe('an external rename of a DIRTY open file keeps both versions', () => {

  async function dirtyThenRenamed(r: Rig): Promise<string> {
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    r.files.set('/vault/sub/b.md', r.files.get('/vault/a.md') as string);
    r.files.delete('/vault/a.md');
    await r.synth.file.handleExternalChanges([
      { type: 'modify', path: '/vault/a.md' }, { type: 'modify', path: '/vault/sub/b.md' },
    ]);
    return id;
  }

  it('the buffer keeps the user\'s text', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await dirtyThenRenamed(r);
    expect(r.doc(id).mkdn).toBe(MINE);
  });

  it('a flush leaves the moved file\'s bytes alone', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    await dirtyThenRenamed(r);
    await r.documents.flushAll();
    expect(r.files.get('/vault/sub/b.md')).toBe('A\n');
  });

  it('a flush does not recreate the old path', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    await dirtyThenRenamed(r);
    await r.documents.flushAll();
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

});

describe('rapid repeated external writes to a DIRTY open doc', () => {

  async function burst(r: Rig, batched: boolean): Promise<string> {
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    if (batched) {
      r.files.set('/vault/a.md', 'E1\n');
      r.files.set('/vault/a.md', 'E2\n');
      r.files.set('/vault/a.md', 'E3\n');
      await r.synth.file.handleExternalChanges([
        { type: 'modify', path: '/vault/a.md' }, { type: 'modify', path: '/vault/a.md' }, { type: 'modify', path: '/vault/a.md' },
      ]);
    } else {
      for (const e of ['E1\n', 'E2\n', 'E3\n']) {
        await externalWrite(r, '/vault/a.md', e);
        await r.documents.flush(id);           // an autosave fires between the writes
      }
    }
    return id;
  }

  for (const batched of [false, true]) {
    const shape: string = batched ? 'three writes in one watcher batch' : 'three writes in three batches, autosaving between';
    it(`${shape}: the buffer keeps the user's text`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await burst(r, batched);
      await r.documents.flushAll();
      expect(r.doc(id).mkdn).toBe(MINE);
    });

    it(`${shape}: the disk keeps the last external bytes`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      await burst(r, batched);
      await r.documents.flushAll();
      expect(r.files.get('/vault/a.md')).toBe('E3\n');
    });

    it(`${shape}: "Reload from disk" takes the last external bytes`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await burst(r, batched);
      await reloadFromDisk(r, id);
      expect(r.doc(id).mkdn).toBe('E3\n');
    });
  }

});

describe('an external write identical to the DIRTY buffer is not a conflict', () => {

  it('no conflict banner is raised by the watcher event', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    await externalWrite(r, '/vault/a.md', MINE);
    expect(bannerFor(r, id)).toBe(false);
  });

  it('a save after it does not mark the doc conflicted', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    await externalWrite(r, '/vault/a.md', MINE);
    await r.documents.save(id);
    expect(r.doc(id).isConflicted).toBeFalsy();
  });

});

describe('an external write to a DIFFERENT file leaves this dirty doc alone', () => {

  async function dirtyThenOtherWritten(r: Rig): Promise<string> {
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, MINE);
    await externalWrite(r, '/vault/b.md', EXTERNAL);
    return id;
  }

  it('no conflict banner is raised on this doc', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n', '/vault/b.md': 'B\n' });
    const id: string = await dirtyThenOtherWritten(r);
    expect(bannerFor(r, id)).toBe(false);
  });

  it('this doc\'s unsaved edits still save', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n', '/vault/b.md': 'B\n' });
    const id: string = await dirtyThenOtherWritten(r);
    await r.documents.save(id);
    expect(r.files.get('/vault/a.md')).toBe(MINE);
  });

  it('the other file keeps its external bytes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n', '/vault/b.md': 'B\n' });
    const id: string = await dirtyThenOtherWritten(r);
    await r.documents.save(id);
    expect(r.files.get('/vault/b.md')).toBe(EXTERNAL);
  });

});

// ------------------------------------------------------------------ failure tier

describe('FAILURE: a conflict choice whose disk read fails drops neither version', () => {

  it('the injected read failure reaches cmd.read (the trigger is real)', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    r.fs.failNext('readTextFile', new Error('EIO: read failed'));
    await expect(r.synth.cmd.read('/vault/a.md', { as: 'uri' })).rejects.toThrow('EIO');
  });

  interface ChoiceCase {
    choice: string;
    run(r: Rig, id: string): Promise<void>;
  }
  const CHOICES: ChoiceCase[] = [
    { choice: '"Reload from disk"', run: reloadFromDisk },
    { choice: '"Keep yours"', run: keepLocal },
  ];

  for (const c of CHOICES) {
    it(`${c.choice}: the buffer keeps the user's text`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      r.fs.failNext('readTextFile', new Error('EIO: read failed'));
      await c.run(r, id);
      expect(r.doc(id).mkdn).toBe(MINE);
    });

    it(`${c.choice}: the disk keeps the external bytes`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      r.fs.failNext('readTextFile', new Error('EIO: read failed'));
      await c.run(r, id);
      expect(r.files.get('/vault/a.md')).toBe(EXTERNAL);
    });

    it(`${c.choice}: the conflict banner stays up (the choice did not land)`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      r.fs.failNext('readTextFile', new Error('EIO: read failed'));
      await c.run(r, id);
      expect(bannerFor(r, id)).toBe(true);
    });

    it(`${c.choice}: the user is told the choice failed`, async () => {
      const r: Rig = await rig({ '/vault/a.md': 'A\n' });
      const id: string = await dirtyThenExternal(r);
      r.fs.failNext('readTextFile', new Error('EIO: read failed'));
      await c.run(r, id);
      expect(r.told.length).toBeGreaterThan(0);
    });
  }

});

describe('FAILURE: "Keep yours" whose write fails drops neither version', () => {

  async function keepWithFailedWrite(r: Rig): Promise<string> {
    const id: string = await dirtyThenExternal(r);
    failNthWrite(r, 1);
    await keepLocal(r, id);
    return id;
  }

  it('the user is told the save failed', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    await keepWithFailedWrite(r);
    expect(r.told).toStrictEqual(['Could not save "a.md"']);
  });

  it('the disk keeps the external bytes', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    await keepWithFailedWrite(r);
    expect(r.files.get('/vault/a.md')).toBe(EXTERNAL);
  });

  it('the buffer keeps the user\'s text, still dirty', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await keepWithFailedWrite(r);
    expect([r.doc(id).mkdn, r.doc(id).isDirty]).toStrictEqual([MINE, true]);
  });

  it('the conflict banner stays up (the choice did not land)', async () => {
    const r: Rig = await rig({ '/vault/a.md': 'A\n' });
    const id: string = await keepWithFailedWrite(r);
    expect(bannerFor(r, id)).toBe(true);
  });

});
