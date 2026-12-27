/**
 * a file tree rename over the real synth: the tree and the disk never disagree once a rename
 * settles, and the user always sees what happened. Renaming one of two files that share a
 * name is how a refused index gets fixed, so that rename lands by address and says its links
 * stayed; a rename the refused index cannot ripple is refused out loud and the tree reverts.
 * A drop onto a folder that holds the name asks the same "Name already in use" dialog.
 *
 * The rig is the real app stack over the harness's in-mem vault: the file tree's commands
 * (FileTree builds them so) with the view's rename handler as `onrename`, the real toast
 * store as what the user is told, and a confirm stub that answers as the user would
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';

import { setupVault, createMemPath } from '../feat/harness';
import type { MemFs, VaultHandle } from '../feat/harness';
import { createOverwrite } from '$lib/gui/interact/name-conflict';
import { createToasts } from '$lib/gui/interact/toast';
import type { Toast, ToastController } from '$lib/gui/interact/toast';
import { coordFsAdapter } from '$lib/gui/tools/tree/file/actions';
import { createFileCommands } from '$lib/gui/tools/tree/file/commands';
import type { FileCommands } from '$lib/gui/tools/tree/file/commands';
import { createTreeRename } from '$lib/gui/tools/tree/file/rename';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { findNodeByPath } from '$lib/gui/tools/tree/file/utils';
import type { PathAdapter } from '$lib/system/types';

import { vaultTree } from './fixtures/file-tree';

// rig

interface Rig {
  files: Map<string, string>;
  /** the in-mem fs: `failNext` makes the next disk op reject */
  fs: MemFs;
  synth: synthesis.Synth;
  tree: FileSystemNode;
  treeState: FileTreeState;
  /** every toast the user was shown, oldest first */
  toasts: () => Toast[];
  /** the dialogs the user was asked: the type, and the note rows the tree showed under the dialog */
  asked: () => { type: string; rows: string[] }[];
  /** what each dialog said, and the labels of its buttons, oldest first */
  dialogs: () => { message: string; actions: string[] }[];
  /** the files Open existing opened, oldest first */
  opened: () => string[];
  /** rename a row as the inline input commits it (Enter), and wait for the tree to settle */
  rename(path: string, newName: string): Promise<void>;
  /** drop a row onto a folder, and wait for the tree to settle */
  move(path: string, folder: string): Promise<void>;
  /** the tree's node at a path, or null */
  node(path: string): FileSystemNode | null;
  /** the rows under a folder as the tree holds them, each as name@path, sorted */
  rows(path: string): string[];
}

interface RigOpts {
  /** what the user answers to any dialog; 'abort' when unset */
  answer?: string;
  /** what the user answers to each dialog, in order; `answer` once they run out */
  answers?: string[];
  /** what the user types into each name input, in order; null (Cancel) once they run out */
  names?: (string | null)[];
  /** the index must be refused when the rig is built */
  refused?: boolean;
  /** the "Name already in use" answer chosen in settings; 'ask' when unset */
  preset?: string;
}

async function rig(seed: Record<string, string>, opts: RigOpts = {}): Promise<Rig> {
  const vault: VaultHandle = await setupVault({ seed });
  if ((opts.refused ?? false) && vault.synth.caudex.isReady()) throw new Error('the rig expected a refused index');
  const path: PathAdapter = createMemPath();
  const toasts: ToastController = createToasts();
  const treeState: FileTreeState = createFileTreeState();
  const tree: FileSystemNode = vaultTree(vault.files);
  const asked: { type: string; rows: string[] }[] = [];
  const dialogs: { message: string; actions: string[] }[] = [];
  const opened: string[] = [];
  const names: (string | null)[] = [...(opts.names ?? [])];
  const answers: string[] = [...(opts.answers ?? [])];
  const confirm = {
    ask: async (req: { type: string; message: string; actions: { label: string }[] }): Promise<string> => {
      const notes: FileSystemNode[] = (tree.children ?? []).filter((n: FileSystemNode): boolean => n.name.endsWith('.md'));
      asked.push({ type: req.type, rows: notes.map((n: FileSystemNode): string => n.name).sort() });
      dialogs.push({ message: req.message, actions: req.actions.map((a: { label: string }): string => a.label) });
      return answers.shift() ?? opts.answer ?? 'abort';
    },
    askName: async (): Promise<string | null> => names.shift() ?? null,
    nameConflictDefault: (): string => opts.preset ?? 'ask',
  };
  let seq: number = 0;
  const commands: FileCommands = createFileCommands({
    coordFs: coordFsAdapter(vault.fs, vault.synth.file, vault.synth.cmd),
    rawFs: vault.fs,
    takenName: vault.synth.file.takenName,
    syncExternal: vault.synth.file.syncExternal,
    path,
    createDoc: vault.fileOps.createDoc,
    read: (uri: string): Promise<{ content: string }> => vault.synth.cmd.read(uri, { as: 'uri' }),
    reveal: async (): Promise<void> => {},
    confirm,
    delDest: (): synthesis.DelDest => 'trash',
    unsavedAt: (): string[] => [],
    fail: toasts.fail,
    overwriteOccupant: createOverwrite(vault.synth, toasts.fail, (): void => {}),
    replaced: async (): Promise<void> => undefined,
    treeState,
    getTree: (): FileSystemNode => tree,
    invalidate: (): void => {},
    genId: (): string => `fe-${++seq}`,
    callbacks: {
      onopen: (detail: { path: string }): void => { opened.push(detail.path); },
      onrename: createTreeRename({
        cmd: vault.synth.cmd,
        indexReady: (): boolean => vault.synth.caudex.isReady(),
        confirm,
        openExisting: async (uri: string): Promise<void> => { opened.push(uri); },
        isFolder: async (uri: string): Promise<boolean> => (await vault.fs.stat(uri)).isFolder,
        overwrite: createOverwrite(vault.synth, toasts.fail, (): void => {}),
        replaced: async (): Promise<void> => undefined,
        notify: toasts.notify,
      }),
    },
  });
  return {
    files: vault.files,
    fs: vault.fs,
    synth: vault.synth,
    tree,
    treeState,
    toasts: (): Toast[] => get(toasts.toasts),
    asked: (): { type: string; rows: string[] }[] => asked,
    dialogs: (): { message: string; actions: string[] }[] => dialogs,
    opened: (): string[] => opened,
    rename: async (p: string, newName: string): Promise<void> => {
      const node: FileSystemNode | null = findNodeByPath(tree, p);
      if (!node) throw new Error(`no row at ${p}`);
      treeState.resetFocus({ path: p, name: node.name, type: node.type, isRenamingNode: true });
      // the inline input edits the tree state's draft; the row keeps its disk name
      treeState.renameValue.set(newName);
      await commands.renameNode({ path: p, newName });
    },
    move: async (p: string, folder: string): Promise<void> => {
      await commands.performMove({ sourcePath: p, targetPath: folder });
    },
    node: (p: string): FileSystemNode | null => findNodeByPath(tree, p),
    rows: (p: string): string[] => {
      const folder: FileSystemNode | null = findNodeByPath(tree, p);
      if (!folder) throw new Error(`no row at ${p}`);
      return (folder.children ?? []).map((n: FileSystemNode): string => `${n.name}@${n.path}`).sort();
    },
  };
}

// ================================================================== a rename while the index is refused

const SHARED_NAME: Record<string, string> = {
  '/vault/projects/readme.md': '# projects\n',
  '/vault/docs/readme.md': '# docs\n',
  '/vault/lambda.md': '# lambda\n',
  '/vault/mu.md': 'see [[lambda]] and [[readme]]\n',
};

describe('a rename while two files share a name (the index is refused)', () => {

  it('happy path: renaming one of the two files lands on disk, and the tree shows it', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/projects/readme.md', 'project-readme.md');
    expect(r.files.get('/vault/projects/project-readme.md')).toBe('# projects\n');
    expect(r.files.has('/vault/projects/readme.md')).toBe(false);
    expect(r.node('/vault/projects/project-readme.md')?.name).toBe('project-readme.md');
    expect(r.node('/vault/projects/readme.md')).toBeNull();
  });

  it('happy path: renaming one of the two files clears the refusal', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/projects/readme.md', 'project-readme.md');
    expect(r.synth.caudex.isReady()).toBe(true);
    expect(r.synth.caudex.indexError()).toBeNull();
  });

  it('warning: the user is told the links to the shared name stayed as they were', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/projects/readme.md', 'project-readme.md');
    expect(r.files.get('/vault/mu.md')).toBe('see [[lambda]] and [[readme]]\n');
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['notice']);
    expect(r.toasts()[0].title).toBe('Links to "readme" were not updated');
    expect(r.toasts()[0].message).toContain('"readme.md" was renamed to "project-readme.md"');
    expect(r.asked()).toEqual([]);
  });

  it('happy path: renaming one of the two files to a bare name lands it as a Markdown note, and the tree and the notice show that name', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/projects/readme.md', 'project-readme');
    expect(r.files.get('/vault/projects/project-readme.md')).toBe('# projects\n');
    expect(r.files.has('/vault/projects/project-readme')).toBe(false);
    expect(r.files.has('/vault/projects/readme.md')).toBe(false);
    expect(r.node('/vault/projects/project-readme.md')?.name).toBe('project-readme.md');
    expect(r.node('/vault/projects/project-readme')).toBeNull();
    expect(r.toasts()[0].message).toContain('"readme.md" was renamed to "project-readme.md"');
  });

  it('error: renaming a file whose links the refused index cannot rewrite is refused out loud, and the tree reverts', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/lambda.md', 'lambda2.md');
    expect(r.files.get('/vault/lambda.md')).toBe('# lambda\n');
    expect(r.files.has('/vault/lambda2.md')).toBe(false);
    expect(r.node('/vault/lambda.md')?.name).toBe('lambda.md');
    expect(r.node('/vault/lambda2.md')).toBeNull();
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/lambda.md', name: 'lambda.md', isRenamingNode: false }));
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['failure']);
    expect(r.toasts()[0].title).toBe('Could not rename "lambda.md"');
    expect(r.toasts()[0].message).toContain('the index is refused');
    expect(r.toasts()[0].message).toContain('readme');
  });

  it('happy path: once the shared name is fixed, the rename that was refused lands with its links updated', async () => {
    const r: Rig = await rig(SHARED_NAME, { refused: true });
    await r.rename('/vault/projects/readme.md', 'project-readme.md');
    await r.rename('/vault/lambda.md', 'lambda2.md');
    expect(r.files.get('/vault/lambda2.md')).toBe('# lambda\n');
    expect(r.files.has('/vault/lambda.md')).toBe(false);
    expect(r.files.get('/vault/mu.md')).toBe('see [[lambda2]] and [[readme]]\n');
    expect(r.node('/vault/lambda2.md')?.name).toBe('lambda2.md');
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['notice']);
  });

});

// ================================================================== a rename to a bare name

const BARE: Record<string, string> = {
  '/vault/alpha.md': '# alpha\n',
  '/vault/mu.md': 'see [[alpha]]\n',
};

describe('a note renamed to a bare name', () => {

  it('happy path: the note lands with .md, its links follow, and the tree shows the .md name', async () => {
    const r: Rig = await rig(BARE);
    await r.rename('/vault/alpha.md', 'gamma');
    expect(r.files.get('/vault/gamma.md')).toBe('# alpha\n');
    expect(r.files.has('/vault/gamma')).toBe(false);
    expect(r.files.get('/vault/mu.md')).toBe('see [[gamma]]\n');
    expect(r.node('/vault/gamma.md')?.name).toBe('gamma.md');
    expect(r.node('/vault/gamma')).toBeNull();
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/gamma.md', name: 'gamma.md' }));
    expect(r.asked()).toEqual([]);
    expect(r.toasts()).toEqual([]);
  });

  it('edge: the note name without .md changes nothing', async () => {
    const r: Rig = await rig(BARE);
    await r.rename('/vault/alpha.md', 'alpha');
    expect(r.files.get('/vault/alpha.md')).toBe('# alpha\n');
    expect(r.files.get('/vault/mu.md')).toBe('see [[alpha]]\n');
    expect(r.node('/vault/alpha.md')?.name).toBe('alpha.md');
    expect(r.asked()).toEqual([]);
    expect(r.toasts()).toEqual([]);
  });

});

// ================================================================== a rename onto a taken name

const TAKEN: Record<string, string> = {
  '/vault/alpha.md': '# alpha\n',
  '/vault/beta.md': '# beta\n',
  '/vault/mu.md': 'see [[alpha]]\n',
};

const TAKEN_FOLDER: Record<string, string> = {
  '/vault/a/one.md': '# one\n',
  '/vault/b/two.md': '# two\n',
};

describe('a rename onto a taken name', () => {

  it('happy path: while the "Name already in use" dialog is open, the tree shows the old name and one row for the taken name', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'abort' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.asked()).toEqual([{ type: 'name-conflict', rows: ['alpha.md', 'beta.md', 'mu.md'] }]);
  });

  it('happy path: Abort keeps both files, and the tree shows the old name', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'abort' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.files.get('/vault/alpha.md')).toBe('# alpha\n');
    expect(r.files.get('/vault/beta.md')).toBe('# beta\n');
    expect(r.node('/vault/alpha.md')?.name).toBe('alpha.md');
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/alpha.md', name: 'alpha.md', isRenamingNode: false }));
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: after Abort, the tree shows one row per file, each at its own path', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'abort' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.rows('/vault')).toEqual([
      'alpha.md@/vault/alpha.md',
      'beta.md@/vault/beta.md',
      'config.toml@/vault/config.toml',
      'mu.md@/vault/mu.md',
      't.doc.toml@/vault/t.doc.toml',
    ]);
  });

  it('edge: after Abort over a name that sorts first, the tree shows one row per file, each at its own path', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'abort' });
    await r.rename('/vault/beta.md', 'alpha.md');
    expect(r.files.get('/vault/alpha.md')).toBe('# alpha\n');
    expect(r.files.get('/vault/beta.md')).toBe('# beta\n');
    expect(r.rows('/vault')).toEqual([
      'alpha.md@/vault/alpha.md',
      'beta.md@/vault/beta.md',
      'config.toml@/vault/config.toml',
      'mu.md@/vault/mu.md',
      't.doc.toml@/vault/t.doc.toml',
    ]);
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/beta.md', name: 'beta.md', isRenamingNode: false }));
  });

  it('edge: after Abort on a folder renamed onto a taken folder name, each folder keeps its own files', async () => {
    const r: Rig = await rig(TAKEN_FOLDER, { answer: 'abort' });
    await r.rename('/vault/b', 'a');
    expect(r.files.get('/vault/a/one.md')).toBe('# one\n');
    expect(r.files.get('/vault/b/two.md')).toBe('# two\n');
    expect(r.rows('/vault')).toEqual(['a@/vault/a', 'b@/vault/b', 'config.toml@/vault/config.toml', 't.doc.toml@/vault/t.doc.toml']);
    expect(r.rows('/vault/a')).toEqual(['one.md@/vault/a/one.md']);
    expect(r.rows('/vault/b')).toEqual(['two.md@/vault/b/two.md']);
  });

  it('happy path: Pick another name reopens the input on the old row, holding the old name, and both files stay', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'alter' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.asked()).toEqual([{ type: 'name-conflict', rows: ['alpha.md', 'beta.md', 'mu.md'] }]);
    expect(r.files.get('/vault/alpha.md')).toBe('# alpha\n');
    expect(r.files.get('/vault/beta.md')).toBe('# beta\n');
    expect(r.node('/vault/alpha.md')?.name).toBe('alpha.md');
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/alpha.md', name: 'alpha.md', isRenamingNode: true }));
    expect(get(r.treeState.renameValue)).toBe('alpha.md');
  });

  it('happy path: while the "Name already in use" dialog is open before Overwrite, the tree shows the old name and one row for the taken name', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'overwrite' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.asked()).toEqual([{ type: 'name-conflict', rows: ['alpha.md', 'beta.md', 'mu.md'] }]);
  });

  it('happy path: Overwrite removes the taken file, lands the rename with its links, and the tree shows the new name once', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'overwrite' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.files.get('/vault/beta.md')).toBe('# alpha\n');
    expect(r.files.has('/vault/alpha.md')).toBe(false);
    expect(r.files.get('/vault/mu.md')).toBe('see [[beta]]\n');
    // the renamed row sits at the new address; the occupant's row leaves on the refresh the
    // coordinator's bumpFsChanged triggers in FileTree, which this rig does not run
    expect(r.node('/vault/beta.md')?.name).toBe('beta.md');
    expect(r.node('/vault/alpha.md')).toBeNull();
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/beta.md', name: 'beta.md' }));
    expect(r.toasts()).toEqual([]);
  });

});

// ================================================================== a rename that changes the file type

describe('a note renamed to another file type', () => {

  it('happy path: while the change confirm is open, the tree shows the old name', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'cancel' });
    await r.rename('/vault/alpha.md', 'alpha.txt');
    expect(r.asked()).toEqual([{ type: 'file-ext-change', rows: ['alpha.md', 'beta.md', 'mu.md'] }]);
  });

  it('happy path: Cancel keeps the note, and the tree shows the old name', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'cancel' });
    await r.rename('/vault/alpha.md', 'alpha.txt');
    expect(r.files.get('/vault/alpha.md')).toBe('# alpha\n');
    expect(r.files.has('/vault/alpha.txt')).toBe(false);
    expect(r.node('/vault/alpha.md')?.name).toBe('alpha.md');
    expect(r.node('/vault/alpha.txt')).toBeNull();
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/alpha.md', name: 'alpha.md', isRenamingNode: false }));
  });

  it('happy path: Change extension lands the new name, and the tree shows it', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'change' });
    await r.rename('/vault/alpha.md', 'alpha.txt');
    expect(r.files.get('/vault/alpha.txt')).toBe('# alpha\n');
    expect(r.files.has('/vault/alpha.md')).toBe(false);
    expect(r.node('/vault/alpha.txt')?.name).toBe('alpha.txt');
    expect(r.node('/vault/alpha.md')).toBeNull();
    expect(get(r.treeState.focusNode)).toEqual(expect.objectContaining({ path: '/vault/alpha.txt', name: 'alpha.txt' }));
  });

});

// ================================================================== a folder renamed onto a taken folder name

describe('a folder renamed onto a taken folder name', () => {

  it('happy path: the "Name already in use" dialog names a folder, and says Overwrite trashes everything in it', async () => {
    const r: Rig = await rig(TAKEN_FOLDER, { answer: 'abort' });
    await r.rename('/vault/b', 'a');
    expect(r.dialogs().map((d: { message: string }): string => d.message))
      .toEqual(['A folder named "a" already exists at /vault/a. Overwrite moves that folder and everything in it to the trash.']);
  });

  it('happy path: the dialog offers no Open existing, since a folder cannot open in the editor', async () => {
    const r: Rig = await rig(TAKEN_FOLDER, { answer: 'abort' });
    await r.rename('/vault/b', 'a');
    expect(r.dialogs().map((d: { actions: string[] }): string[] => d.actions)).toEqual([['Pick another name', 'Overwrite', 'Abort']]);
  });

  it('happy path: Overwrite trashes the taken folder with its files, and the renamed folder lands in its place', async () => {
    const r: Rig = await rig(TAKEN_FOLDER, { answer: 'overwrite' });
    await r.rename('/vault/b', 'a');
    expect(r.files.get('/vault/a/two.md')).toBe('# two\n');
    expect(r.files.has('/vault/a/one.md')).toBe(false);
    expect(r.files.has('/vault/b/two.md')).toBe(false);
    expect(r.toasts()).toEqual([]);
  });

  it('edge case: with Open existing chosen in settings, a folder conflict asks instead, and opens nothing', async () => {
    const r: Rig = await rig(TAKEN_FOLDER, { answer: 'abort', preset: 'open' });
    await r.rename('/vault/b', 'a');
    expect(r.dialogs()).toHaveLength(1);
    expect(r.opened()).toEqual([]);
    expect(r.files.get('/vault/a/one.md')).toBe('# one\n');
    expect(r.files.get('/vault/b/two.md')).toBe('# two\n');
  });

  it('happy path: a note renamed onto a taken note name still names a file and offers Open existing', async () => {
    const r: Rig = await rig(TAKEN, { answer: 'abort' });
    await r.rename('/vault/alpha.md', 'beta.md');
    expect(r.dialogs()).toEqual([{
      message: 'A file named "beta" already exists at /vault/beta.md. Overwrite moves that file to the trash.',
      actions: ['Open existing', 'Pick another name', 'Overwrite', 'Abort'],
    }]);
  });

});

// ================================================================== a drop onto a folder that holds the name

const DROP_NOTE: Record<string, string> = {
  '/vault/readme.md': '# mine\n',
  '/vault/docs/readme.md': '# docs\n',
};

const DROP_FILE: Record<string, string> = {
  '/vault/data.txt': 'mine\n',
  '/vault/docs/data.txt': 'theirs\n',
};

const DROP_FOLDER: Record<string, string> = {
  '/vault/box/two.md': '# two\n',
  '/vault/a/box/one.md': '# one\n',
};

const DROP_ELSEWHERE: Record<string, string> = {
  ...DROP_NOTE,
  '/vault/other/taken.md': '# taken\n',
};

/** two folders elsewhere hold the name the second pick types */
const DROP_TWICE: Record<string, string> = {
  ...DROP_ELSEWHERE,
  '/vault/more/taken.md': '# taken too\n',
};

describe('a drop onto a folder that holds the name', () => {

  it('happy path: the "Name already in use" dialog names the file the folder holds', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'abort', refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.dialogs()).toEqual([{
      message: 'A file named "readme" already exists at /vault/docs/readme.md. Overwrite moves that file to the trash.',
      actions: ['Open existing', 'Pick another name', 'Overwrite', 'Abort'],
    }]);
  });

  it('happy path: Abort keeps both files where they were, and tells the user nothing more', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'abort', refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.rows('/vault/docs')).toEqual(['readme.md@/vault/docs/readme.md']);
    expect(r.toasts()).toEqual([]);
  });

  it('warning: with Abort chosen in settings, the drop asks nothing, says why at the row, and keeps both files where they were', async () => {
    const r: Rig = await rig(DROP_NOTE, { preset: 'abort', refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.dialogs()).toEqual([]);
    expect(get(r.treeState.refusedHint)?.text).toBe('name exists, not moved');
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: Open existing opens the file the folder holds, and both files stay', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'open', refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.opened()).toEqual(['/vault/docs/readme.md']);
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
  });

  it('happy path: Overwrite trashes the file the folder holds, and the dropped file lands in its place', async () => {
    const r: Rig = await rig(DROP_FILE, { answer: 'overwrite' });
    await r.move('/vault/data.txt', '/vault/docs');
    expect(r.files.get('/vault/docs/data.txt')).toBe('mine\n');
    expect(r.files.has('/vault/data.txt')).toBe(false);
    expect(r.rows('/vault/docs')).toEqual(['data.txt@/vault/docs/data.txt']);
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: Overwrite of a note whose name the vault shares trashes the note the folder holds, by its path, and the dropped note lands in its place', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'overwrite', refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# mine\n');
    expect(r.files.has('/vault/readme.md')).toBe(false);
    expect(r.rows('/vault/docs')).toEqual(['readme.md@/vault/docs/readme.md']);
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: Pick another name lands the dropped note in the folder under the name typed, and both files stay', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'alter', names: ['readme-old.md'], refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.files.get('/vault/docs/readme-old.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.files.has('/vault/readme.md')).toBe(false);
    expect(r.rows('/vault/docs')).toEqual(['readme-old.md@/vault/docs/readme-old.md', 'readme.md@/vault/docs/readme.md']);
  });

  it('happy path: Cancel on the name input keeps both files where they were', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'alter', names: [null], refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
  });

  it('happy path: Pick another name onto a name another folder holds asks again, naming that file, and a free second name lands the note', async () => {
    const r: Rig = await rig(DROP_ELSEWHERE, { answer: 'alter', names: ['taken.md', 'free.md'], refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.dialogs().map((d: { message: string }): string => d.message)).toEqual([
      'A file named "readme" already exists at /vault/docs/readme.md. Overwrite moves that file to the trash.',
      'A file named "taken" already exists at /vault/other/taken.md. Overwrite moves that file to the trash.',
    ]);
    expect(r.files.get('/vault/docs/free.md')).toBe('# mine\n');
    expect(r.files.has('/vault/readme.md')).toBe(false);
    expect(r.files.get('/vault/other/taken.md')).toBe('# taken\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: Overwrite in the dialog asked again trashes the note it names at its path, though the vault holds that name twice, then asks again for the other note of that name', async () => {
    const r: Rig = await rig(DROP_TWICE, { answers: ['alter', 'overwrite'], names: ['taken.md'], refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.dialogs().map((d: { message: string }): string => d.message)).toEqual([
      'A file named "readme" already exists at /vault/docs/readme.md. Overwrite moves that file to the trash.',
      'A file named "taken" already exists at /vault/other/taken.md. Overwrite moves that file to the trash.',
      'A file named "taken" already exists at /vault/more/taken.md. Overwrite moves that file to the trash.',
    ]);
    expect(r.files.has('/vault/other/taken.md')).toBe(false);
    expect(r.rows('/vault/other')).toEqual([]);
    expect(r.files.get('/vault/more/taken.md')).toBe('# taken too\n');
    // the third dialog was aborted: the dropped note stays where it was
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.rows('/vault/docs')).toEqual(['readme.md@/vault/docs/readme.md']);
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: Overwrite answered again trashes the other note of that name too, and the dropped note lands under it', async () => {
    const r: Rig = await rig(DROP_TWICE, { answers: ['alter', 'overwrite', 'overwrite'], names: ['taken.md'], refused: true });
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.dialogs()).toHaveLength(3);
    expect(r.files.has('/vault/other/taken.md')).toBe(false);
    expect(r.files.has('/vault/more/taken.md')).toBe(false);
    expect(r.files.get('/vault/docs/taken.md')).toBe('# mine\n');
    expect(r.files.has('/vault/readme.md')).toBe(false);
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.rows('/vault/docs')).toEqual(['readme.md@/vault/docs/readme.md', 'taken.md@/vault/docs/taken.md']);
    expect(r.rows('/vault/more')).toEqual([]);
    expect(r.toasts()).toEqual([]);
  });

  it('error: an Overwrite whose delete fails moves nothing, keeps both files and both rows, and names the file it could not delete', async () => {
    const r: Rig = await rig(DROP_NOTE, { answer: 'overwrite', refused: true });
    r.fs.failNext('trashFile', new Error('EACCES: permission denied'));
    await r.move('/vault/readme.md', '/vault/docs');
    expect(r.files.get('/vault/readme.md')).toBe('# mine\n');
    expect(r.files.get('/vault/docs/readme.md')).toBe('# docs\n');
    expect(r.rows('/vault/docs')).toEqual(['readme.md@/vault/docs/readme.md']);
    expect(r.rows('/vault')).toContain('readme.md@/vault/readme.md');
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['failure']);
    expect(r.toasts()[0].title).toBe('Could not delete the existing "readme"');
    expect(r.toasts()[0].message).toContain('EACCES');
  });

  it('happy path: a folder dropped onto a folder holding its name gets the folder dialog', async () => {
    const r: Rig = await rig(DROP_FOLDER, { answer: 'abort' });
    await r.move('/vault/box', '/vault/a');
    expect(r.dialogs()).toEqual([{
      message: 'A folder named "box" already exists at /vault/a/box. Overwrite moves that folder and everything in it to the trash.',
      actions: ['Pick another name', 'Overwrite', 'Abort'],
    }]);
  });

  it('happy path: Overwrite trashes the folder held there with its files, and the dropped folder lands in its place', async () => {
    const r: Rig = await rig(DROP_FOLDER, { answer: 'overwrite' });
    await r.move('/vault/box', '/vault/a');
    expect(r.files.get('/vault/a/box/two.md')).toBe('# two\n');
    expect(r.files.has('/vault/a/box/one.md')).toBe(false);
    expect(r.files.has('/vault/box/two.md')).toBe(false);
    expect(r.toasts()).toEqual([]);
  });

});
