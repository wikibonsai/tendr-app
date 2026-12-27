/**
 * files dropped from outside the app onto the file tree, over the real synth: each file is
 * copied whole into the folder under the pointer, nothing half written is ever left under the
 * real name, a taken name asks the same "Name already in use" dialog a move does, and the
 * copy reaches the index through the cold sync (the watcher drops its event for a path an
 * Overwrite's delete just marked as the app's own write).
 *
 * The rig is the real app stack over the harness's in-mem vault: the file tree's commands
 * (FileTree builds them so) over the raw fs the bytes land through, the HTML drop handler
 * over a stubbed row hit test, the real toast store as what the user is told, and a confirm
 * stub that answers as the user would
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
import type { CopyFs } from '$lib/gui/tools/tree/file/actions';
import { createFileCommands } from '$lib/gui/tools/tree/file/commands';
import type { DroppedFile, FileCommands } from '$lib/gui/tools/tree/file/commands';
import { createFileDrop } from '$lib/gui/tools/tree/file/drop';
import type { DroppedItem, FileDrop, FileDropEvent } from '$lib/gui/tools/tree/file/drop';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { findNodeByPath } from '$lib/gui/tools/tree/file/utils';
import type { PathAdapter } from '$lib/system/types';

import { ROW_RECT, stubRowAt, vaultTree } from './fixtures/file-tree';

// rig

interface Rig {
  files: Map<string, string>;
  /** the in-mem fs: `failNext` makes the next disk op reject */
  fs: MemFs;
  synth: synthesis.Synth;
  tree: FileSystemNode;
  treeState: FileTreeState;
  /** the bytes under each path the copy wrote, following its rename into place */
  bytes: Map<string, Uint8Array>;
  /** the disk ops the copy made, in order */
  ops: string[];
  /** the HTML drop handler, for the drag-over and leave events */
  handler: FileDrop;
  /** every toast the user was shown, oldest first */
  toasts: () => Toast[];
  /** what each dialog said, and the labels of its buttons, oldest first */
  dialogs: () => { message: string; actions: string[] }[];
  /** each name input opened: its button label, and the name it held */
  nameInputs: () => { label: string; value: string }[];
  /** the files Open existing opened, oldest first */
  opened: () => string[];
  /** drop `items` as the HTML drop delivers them, with `row` under the pointer (null = blank tree space), and wait for the copies */
  drop(items: DroppedItem[], row: { path: string; type: 'file' | 'folder' } | null): Promise<void>;
  /** the drop command alone: copy `files` into `folder` */
  dropFiles(files: DroppedFile[], folder: string): Promise<void>;
  /** the watcher's external path, as notify reports the copy */
  external(events: synthesis.WatchEvent[]): Promise<void>;
  /** the tree's node at a path, or null */
  node(path: string): FileSystemNode | null;
  /** the rows under a folder as the tree holds them, each as name@path, sorted */
  rows(path: string): string[];
  /** the temp names left on disk */
  temps(): string[];
}

interface RigOpts {
  /** what the user answers to any dialog; 'abort' when unset */
  answer?: string;
  /** what the user answers to each dialog, in order; `answer` once they run out */
  answers?: string[];
  /** what the user types into each name input, in order; null (Cancel) once they run out */
  names?: (string | null)[];
  /** the "Name already in use" answer chosen in settings; 'ask' when unset */
  preset?: string;
  /** the disk refuses the first text read after a copy renames into place: the cold sync's read of the copy */
  failSyncRead?: Error;
}

async function rig(seed: Record<string, string>, opts: RigOpts = {}): Promise<Rig> {
  const vault: VaultHandle = await setupVault({ seed });
  const path: PathAdapter = createMemPath();
  const toasts: ToastController = createToasts();
  const treeState: FileTreeState = createFileTreeState();
  const tree: FileSystemNode = vaultTree(vault.files);
  const dialogs: { message: string; actions: string[] }[] = [];
  const nameInputs: { label: string; value: string }[] = [];
  const opened: string[] = [];
  const names: (string | null)[] = [...(opts.names ?? [])];
  const answers: string[] = [...(opts.answers ?? [])];
  const confirm = {
    ask: async (req: { type: string; message: string; actions: { label: string }[] }): Promise<string> => {
      dialogs.push({ message: req.message, actions: req.actions.map((a: { label: string }): string => a.label) });
      return answers.shift() ?? opts.answer ?? 'abort';
    },
    askName: async (req: { label: string; value: string }): Promise<string | null> => {
      nameInputs.push({ label: req.label, value: req.value });
      return names.shift() ?? null;
    },
    nameConflictDefault: (): string => opts.preset ?? 'ask',
  };
  // the raw fs the bytes land through, with the bytes and the ops kept for the assertions
  const decoder: TextDecoder = new TextDecoder();
  const bytes: Map<string, Uint8Array> = new Map();
  const ops: string[] = [];
  const rawFs: CopyFs = {
    writeBinaryFile: async (p: string, contents: Uint8Array): Promise<void> => {
      await vault.fs.writeBinaryFile(p, contents);
      vault.files.set(p, decoder.decode(contents));
      bytes.set(p, contents);
      ops.push(`write ${p}`);
    },
    renameFile: async (from: string, to: string, o: { replace: boolean }): Promise<void> => {
      await vault.fs.renameFile(from, to, o);
      const moved: Uint8Array | undefined = bytes.get(from);
      bytes.delete(from);
      if (moved) bytes.set(to, moved);
      ops.push(`rename ${from} -> ${to}`);
      if (opts.failSyncRead) vault.fs.failNext('readTextFile', opts.failSyncRead);
    },
    removeFile: async (p: string): Promise<void> => {
      await vault.fs.removeFile(p);
      bytes.delete(p);
      ops.push(`remove ${p}`);
    },
    exists: (p: string): Promise<boolean> => vault.fs.exists(p),
  };
  let seq: number = 0;
  const commands: FileCommands = createFileCommands({
    coordFs: coordFsAdapter(vault.fs, vault.synth.file, vault.synth.cmd),
    rawFs,
    takenName: (p: string): Promise<synthesis.TakenName | null> => vault.synth.file.takenName(p),
    syncExternal: (): Promise<number> => vault.synth.file.syncExternal(),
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
    },
  });
  let pending: Promise<void> = Promise.resolve();
  const handler: FileDrop = createFileDrop({
    treeState,
    getRootPath: (): string => tree.path,
    dropFiles: (files: File[], targetPath: string, rect: DOMRect): void => {
      pending = commands.dropFiles({ files, targetPath, rect });
    },
    refuse: toasts.notify,
  });
  return {
    files: vault.files,
    fs: vault.fs,
    synth: vault.synth,
    tree,
    treeState,
    bytes,
    ops,
    handler,
    toasts: (): Toast[] => get(toasts.toasts),
    dialogs: (): { message: string; actions: string[] }[] => dialogs,
    nameInputs: (): { label: string; value: string }[] => nameInputs,
    opened: (): string[] => opened,
    drop: async (items: DroppedItem[], row: { path: string; type: 'file' | 'folder' } | null): Promise<void> => {
      stubRowAt(row);
      handler.drop(dropEvent(items));
      await pending;
    },
    dropFiles: async (files: DroppedFile[], folder: string): Promise<void> => {
      await commands.dropFiles({ files, targetPath: folder, rect: ROW_RECT });
    },
    external: async (events: synthesis.WatchEvent[]): Promise<void> => {
      await vault.synth.file.handleExternalChanges(events);
    },
    node: (p: string): FileSystemNode | null => findNodeByPath(tree, p),
    rows: (p: string): string[] => {
      const folder: FileSystemNode | null = findNodeByPath(tree, p);
      if (!folder) throw new Error(`no row at ${p}`);
      return (folder.children ?? []).map((n: FileSystemNode): string => `${n.name}@${n.path}`).sort();
    },
    temps: (): string[] => [...vault.files.keys()].filter((p: string): boolean => p.endsWith('.tmp')),
  };
}

// the drop as the webview delivers it

/** a dropped file: its name and its bytes (a string is its text) */
function file(name: string, content: number[] | string): File {
  return new File([typeof content === 'string' ? content : new Uint8Array(content)], name);
}

function fileItem(f: File): DroppedItem {
  return { kind: 'file', getAsFile: (): File => f, webkitGetAsEntry: () => ({ isDirectory: false, name: f.name }) };
}

function folderItem(name: string): DroppedItem {
  return { kind: 'file', getAsFile: (): null => null, webkitGetAsEntry: () => ({ isDirectory: true, name }) };
}

interface FakeDropEvent extends FileDropEvent {
  prevented: boolean;
}

/** the drag event over the tree at the stubbed row, carrying `items` (a text drag carries no 'Files' type) */
function dropEvent(items: DroppedItem[], types: string[] = ['Files']): FakeDropEvent {
  const event: FakeDropEvent = {
    clientX: 50,
    clientY: 30,
    dataTransfer: { types, items, dropEffect: 'none' },
    prevented: false,
    preventDefault: (): void => { event.prevented = true; },
  };
  return event;
}

const PNG: number[] = [137, 80, 78, 71, 13, 10, 26, 10];

const VAULT: Record<string, string> = {
  '/vault/alpha.md': '# alpha\n',
  '/vault/docs/readme.md': '# docs\n',
  '/vault/docs/pic.png': 'docs png',
  '/vault/other/notes.md': '# notes\n',
  '/vault/other/logo.png': 'other png',
};

const TEMP_THEN_RENAME: RegExp[] = [
  /^write \/vault\/docs\/\.photo\.png\.[0-9a-f-]+\.tmp$/,
  /^rename \/vault\/docs\/\.photo\.png\.[0-9a-f-]+\.tmp -> \/vault\/docs\/photo\.png$/,
];

// ================================================================== one file onto the tree

describe('one file dropped onto the tree', () => {

  it('happy path: an image dropped onto a folder row is copied into that folder, byte for byte', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/photo.png')).toEqual(new Uint8Array(PNG));
    expect(r.dialogs()).toEqual([]);
    expect(r.toasts()).toEqual([]);
  });

  it('happy path: the tree shows the copied image under its folder, and the folder is open', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.rows('/vault/docs')).toEqual(['photo.png@/vault/docs/photo.png', 'pic.png@/vault/docs/pic.png', 'readme.md@/vault/docs/readme.md']);
    expect(r.node('/vault/docs')?.expanded).toBe(true);
  });

  it('happy path: the copy is not an app write, so the watcher indexes it and ![[photo.png]] resolves to it', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    await r.external([{ type: 'create', path: '/vault/docs/photo.png' }]);
    expect(r.synth.caudex.describeRef('photo.png').uri).toBe('/vault/docs/photo.png');
  });

  it('happy path: a drop onto a file row lands in that file\'s folder', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs/readme.md', type: 'file' });
    expect(r.bytes.get('/vault/docs/photo.png')).toEqual(new Uint8Array(PNG));
    expect(r.rows('/vault/docs')).toContain('photo.png@/vault/docs/photo.png');
  });

  it('happy path: a drop onto blank tree space lands in the vault root', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], null);
    expect(r.bytes.get('/vault/photo.png')).toEqual(new Uint8Array(PNG));
    expect(r.rows('/vault')).toContain('photo.png@/vault/photo.png');
  });

  it('happy path: the bytes land under a temp name in the folder, then rename into place', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.ops).toEqual(TEMP_THEN_RENAME.map((shape: RegExp) => expect.stringMatching(shape)));
    expect(r.temps()).toEqual([]);
  });

});

// ================================================================== several files

describe('several files dropped at once', () => {

  it('happy path: each lands, in drop order', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('c.png', [3])), fileItem(file('a.png', [1])), fileItem(file('b.png', [2]))], { path: '/vault/docs', type: 'folder' });
    expect(r.ops.filter((op: string): boolean => op.startsWith('rename')).map((op: string): string => op.slice(op.indexOf('-> ') + 3)))
      .toEqual(['/vault/docs/c.png', '/vault/docs/a.png', '/vault/docs/b.png']);
    expect(r.bytes.get('/vault/docs/a.png')).toEqual(new Uint8Array([1]));
    expect(r.bytes.get('/vault/docs/b.png')).toEqual(new Uint8Array([2]));
    expect(r.bytes.get('/vault/docs/c.png')).toEqual(new Uint8Array([3]));
  });

  it('happy path: a pdf and a note both land; the watcher indexes the note and it resolves as a link target', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('paper.pdf', [37, 80, 68, 70])), fileItem(file('beta.md', 'see [[alpha]]\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/paper.pdf')).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(r.files.get('/vault/docs/beta.md')).toBe('see [[alpha]]\n');
    await r.external([{ type: 'create', path: '/vault/docs/paper.pdf' }, { type: 'create', path: '/vault/docs/beta.md' }]);
    expect(r.synth.caudex.fileContents()['/vault/docs/beta.md']).toBe('see [[alpha]]\n');
    expect(r.synth.caudex.describeRef('beta').uri).toBe('/vault/docs/beta.md');
    expect(r.synth.caudex.describeRef('paper.pdf').uri).toBe('/vault/docs/paper.pdf');
  });

});

// ================================================================== names and sizes

describe('a dropped file\'s name and size', () => {

  it('edge case: a name with spaces is copied byte for byte, name unchanged', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('my photo 1.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/my photo 1.png')).toEqual(new Uint8Array(PNG));
    expect(r.rows('/vault/docs')).toContain('my photo 1.png@/vault/docs/my photo 1.png');
  });

  it('edge case: a name with accents is copied byte for byte, name unchanged', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('café.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/café.png')).toEqual(new Uint8Array(PNG));
  });

  it('edge case: a CJK name is copied byte for byte, name unchanged', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('写真.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/写真.png')).toEqual(new Uint8Array(PNG));
  });

  it('edge case: a long name is copied byte for byte, name unchanged', async () => {
    const r: Rig = await rig(VAULT);
    const long: string = 'a'.repeat(200) + '.png';
    await r.drop([fileItem(file(long, PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get(`/vault/docs/${long}`)).toEqual(new Uint8Array(PNG));
  });

  it('edge case: a zero-byte file copies whole', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('empty.png', []))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/empty.png')).toEqual(new Uint8Array([]));
    expect(r.files.has('/vault/docs/empty.png')).toBe(true);
    expect(r.toasts()).toEqual([]);
  });

  it('edge case: a 100 MB file copies whole', async () => {
    const r: Rig = await rig(VAULT);
    const size: number = 100 * 1024 * 1024;
    const big: ArrayBuffer = new ArrayBuffer(size);
    new Uint8Array(big).fill(7);
    await r.dropFiles([{ name: 'big.bin', arrayBuffer: async (): Promise<ArrayBuffer> => big }], '/vault/docs');
    const landed: Uint8Array | undefined = r.bytes.get('/vault/docs/big.bin');
    expect(landed?.byteLength).toBe(size);
    expect(landed?.[size - 1]).toBe(7);
    expect(r.toasts()).toEqual([]);
  });

});

// ================================================================== a folder in the drop

describe('a drop that mixes a folder and files', () => {

  it('edge case: the folder is refused with a notice naming it, and the files land', async () => {
    const r: Rig = await rig(VAULT);
    await r.drop([fileItem(file('a.png', [1])), folderItem('Photos'), fileItem(file('b.png', [2]))], { path: '/vault/docs', type: 'folder' });
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['notice']);
    expect(r.toasts()[0].title).toBe('Folder not copied');
    expect(r.toasts()[0].message).toContain('"Photos"');
    expect(r.bytes.get('/vault/docs/a.png')).toEqual(new Uint8Array([1]));
    expect(r.bytes.get('/vault/docs/b.png')).toEqual(new Uint8Array([2]));
  });

});

// ================================================================== a collapsed folder

describe('a drop onto a collapsed folder', () => {

  it('edge case: the file lands inside it, and the folder opens to show it', async () => {
    const r: Rig = await rig(VAULT);
    expect(r.node('/vault/docs')?.expanded).toBe(false);
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/photo.png')).toEqual(new Uint8Array(PNG));
    expect(r.node('/vault/docs')?.expanded).toBe(true);
    expect(r.rows('/vault/docs')).toContain('photo.png@/vault/docs/photo.png');
  });

});

// ================================================================== a file from the vault itself

describe('a file dragged from the vault itself', () => {

  it('edge case: it is any other drop, so the name the folder holds asks the taken-name dialog and nothing is copied', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('pic.png', 'docs png'))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs()).toEqual([{
      message: 'A file named "pic.png" already exists at /vault/docs/pic.png. Overwrite moves that file to the trash.',
      actions: ['Open existing', 'Pick another name', 'Overwrite', 'Abort'],
    }]);
    expect(r.files.get('/vault/docs/pic.png')).toBe('docs png');
    expect(r.ops).toEqual([]);
  });

});

// ================================================================== a taken name

describe('a dropped file whose name the folder holds', () => {

  it('warning: the "Name already in use" dialog names the file the folder holds', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs()).toEqual([{
      message: 'A file named "pic.png" already exists at /vault/docs/pic.png. Overwrite moves that file to the trash.',
      actions: ['Open existing', 'Pick another name', 'Overwrite', 'Abort'],
    }]);
  });

  it('warning: Abort copies nothing, and tells the user nothing more', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.get('/vault/docs/pic.png')).toBe('docs png');
    expect(r.ops).toEqual([]);
    expect(r.toasts()).toEqual([]);
    expect(get(r.treeState.refusedHint)).toBeNull();
  });

  it('warning: with Abort chosen in settings, the drop asks nothing, says why at the row, and copies nothing', async () => {
    const r: Rig = await rig(VAULT, { preset: 'abort' });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs()).toEqual([]);
    expect(get(r.treeState.refusedHint)).toEqual({ text: 'name exists, not copied', rect: ROW_RECT });
    expect(r.ops).toEqual([]);
    expect(r.toasts()).toEqual([]);
  });

  it('warning: Pick another name opens the name input holding the dropped name, with a Save button', async () => {
    const r: Rig = await rig(VAULT, { answer: 'alter', names: ['pic-2.png'] });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.nameInputs()).toEqual([{ label: 'Save', value: 'pic.png' }]);
  });

  it('warning: Pick another name copies under the new name, and the file the folder holds stays', async () => {
    const r: Rig = await rig(VAULT, { answer: 'alter', names: ['pic-2.png'] });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.bytes.get('/vault/docs/pic-2.png')).toEqual(new Uint8Array(PNG));
    expect(r.files.get('/vault/docs/pic.png')).toBe('docs png');
    expect(r.rows('/vault/docs')).toEqual(['pic-2.png@/vault/docs/pic-2.png', 'pic.png@/vault/docs/pic.png', 'readme.md@/vault/docs/readme.md']);
    expect(r.toasts()).toEqual([]);
  });

  it('warning: Cancel on the name input copies nothing', async () => {
    const r: Rig = await rig(VAULT, { answer: 'alter', names: [null] });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.ops).toEqual([]);
    expect(r.files.get('/vault/docs/pic.png')).toBe('docs png');
  });

  it('warning: a picked name another file holds asks again, naming that file, and a free second name lands the copy', async () => {
    const r: Rig = await rig(VAULT, { answer: 'alter', names: ['logo.png', 'free.png'] });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs().map((d: { message: string }): string => d.message)).toEqual([
      'A file named "pic.png" already exists at /vault/docs/pic.png. Overwrite moves that file to the trash.',
      'A file named "logo.png" already exists at /vault/other/logo.png. Overwrite moves that file to the trash.',
    ]);
    expect(r.bytes.get('/vault/docs/free.png')).toEqual(new Uint8Array(PNG));
    expect(r.files.get('/vault/other/logo.png')).toBe('other png');
    expect(r.files.get('/vault/docs/pic.png')).toBe('docs png');
  });

  it('warning: Overwrite trashes the file the folder holds, as the dialog said, and the copy lands in its place', async () => {
    const r: Rig = await rig(VAULT, { answer: 'overwrite' });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs()[0].message).toContain('Overwrite moves that file to the trash.');
    expect(r.bytes.get('/vault/docs/pic.png')).toEqual(new Uint8Array(PNG));
    expect(r.files.get('/vault/docs/pic.png')).not.toBe('docs png');
    expect(r.rows('/vault/docs')).toEqual(['pic.png@/vault/docs/pic.png', 'readme.md@/vault/docs/readme.md']);
    expect(r.toasts()).toEqual([]);
  });

  it('warning: Open existing opens the file the folder holds, and copies nothing', async () => {
    const r: Rig = await rig(VAULT, { answer: 'open' });
    await r.drop([fileItem(file('pic.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.opened()).toEqual(['/vault/docs/pic.png']);
    expect(r.ops).toEqual([]);
  });

  it('warning: one dialog per taken file', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('pic.png', PNG)), fileItem(file('readme.md', '# mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs().map((d: { message: string }): string => d.message)).toEqual([
      'A file named "pic.png" already exists at /vault/docs/pic.png. Overwrite moves that file to the trash.',
      'A file named "readme" already exists at /vault/docs/readme.md. Overwrite moves that file to the trash.',
    ]);
    expect(r.ops).toEqual([]);
  });

  it('warning: a dropped note given a bare name lands as a Markdown note', async () => {
    const r: Rig = await rig(VAULT, { answer: 'alter', names: ['readme-2'] });
    await r.drop([fileItem(file('readme.md', '# mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.get('/vault/docs/readme-2.md')).toBe('# mine\n');
    expect(r.files.has('/vault/docs/readme-2')).toBe(false);
    expect(r.rows('/vault/docs')).toContain('readme-2.md@/vault/docs/readme-2.md');
  });

  it('warning: a dropped file whose name a folder holds gets the folder dialog', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('docs', [1]))], null);
    expect(r.dialogs()).toEqual([{
      message: 'A folder named "docs" already exists at /vault/docs. Overwrite moves that folder and everything in it to the trash.',
      actions: ['Pick another name', 'Overwrite', 'Abort'],
    }]);
    expect(r.ops).toEqual([]);
  });

});

describe('a dropped note whose name another folder holds', () => {

  it('warning: the dialog names the note in the other folder, so the index never refuses a duplicate name', async () => {
    const r: Rig = await rig(VAULT, { answer: 'abort' });
    await r.drop([fileItem(file('notes.md', '# mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.dialogs()).toEqual([{
      message: 'A file named "notes" already exists at /vault/other/notes.md. Overwrite moves that file to the trash.',
      actions: ['Open existing', 'Pick another name', 'Overwrite', 'Abort'],
    }]);
    expect(r.ops).toEqual([]);
  });

  it('warning: Overwrite trashes that note at its path, the copy lands, and the watcher indexes it under the name', async () => {
    const r: Rig = await rig(VAULT, { answer: 'overwrite' });
    await r.drop([fileItem(file('notes.md', '# mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.has('/vault/other/notes.md')).toBe(false);
    expect(r.files.get('/vault/docs/notes.md')).toBe('# mine\n');
    expect(r.rows('/vault/other')).toEqual(['logo.png@/vault/other/logo.png']);
    await r.external([{ type: 'create', path: '/vault/docs/notes.md' }]);
    expect(r.synth.caudex.isReady()).toBe(true);
    expect(r.synth.caudex.describeRef('notes').uri).toBe('/vault/docs/notes.md');
  });

});

// ================================================================== Overwrite at the occupant's own path

describe('a dropped note that overwrites the note the folder holds at that path', () => {

  it('warning: the copy is in the index once the drop settles, and its title resolves', async () => {
    const r: Rig = await rig(VAULT, { answer: 'overwrite' });
    await r.drop([fileItem(file('readme.md', ': title :: Mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.get('/vault/docs/readme.md')).toBe(': title :: Mine\n');
    expect(r.synth.caudex.fileContents()['/vault/docs/readme.md']).toBe(': title :: Mine\n');
    expect(r.synth.caudex.describeRef('readme')).toMatchObject({ uri: '/vault/docs/readme.md', title: 'Mine' });
  });

  it('warning: the watcher reports the copy as the delete\'s own write, and the index holds the copy all the same', async () => {
    const r: Rig = await rig(VAULT, { answer: 'overwrite' });
    await r.drop([fileItem(file('readme.md', ': title :: Mine\n'))], { path: '/vault/docs', type: 'folder' });
    await r.external([{ type: 'create', path: '/vault/docs/readme.md' }]);
    expect(r.synth.caudex.describeRef('readme')).toMatchObject({ uri: '/vault/docs/readme.md', title: 'Mine' });
  });

  it('error: a cold sync that fails after the copy landed names the file in a toast, and the copy stays', async () => {
    const r: Rig = await rig(VAULT, { answer: 'overwrite', failSyncRead: new Error('EIO: i/o error') });
    await r.drop([fileItem(file('readme.md', ': title :: Mine\n'))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.get('/vault/docs/readme.md')).toBe(': title :: Mine\n');
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['failure']);
    expect(r.toasts()[0].title).toBe('Copied "readme.md", but could not index it');
    expect(r.toasts()[0].message).toContain('EIO');
  });

});

// ================================================================== the disk refuses

describe('a drop the disk refuses', () => {

  it('error: an unreadable source copies nothing, and a toast names the file', async () => {
    const r: Rig = await rig(VAULT);
    const unreadable: DroppedFile = { name: 'secret.png', arrayBuffer: (): Promise<ArrayBuffer> => Promise.reject(new Error('EACCES: permission denied')) };
    await r.dropFiles([unreadable], '/vault/docs');
    expect(r.ops).toEqual([]);
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['failure']);
    expect(r.toasts()[0].title).toBe('Could not copy "secret.png"');
    expect(r.toasts()[0].message).toContain('EACCES');
  });

  it('error: a failed write leaves nothing under the real name or a temp name, and a toast names the file', async () => {
    const r: Rig = await rig(VAULT);
    r.fs.failNext('writeBinaryFile', new Error('ENOSPC: no space left on device'));
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.has('/vault/docs/photo.png')).toBe(false);
    expect(r.temps()).toEqual([]);
    expect(r.rows('/vault/docs')).toEqual(['pic.png@/vault/docs/pic.png', 'readme.md@/vault/docs/readme.md']);
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['failure']);
    expect(r.toasts()[0].title).toBe('Could not copy "photo.png"');
    expect(r.toasts()[0].message).toContain('ENOSPC');
  });

  it('error: a failed rename into place removes the temp file, the real name never appears, and a toast names the file', async () => {
    const r: Rig = await rig(VAULT);
    r.fs.failNext('renameFile', new Error('EROFS: read-only file system'));
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.ops).toEqual([
      expect.stringMatching(/^write \/vault\/docs\/\.photo\.png\.[0-9a-f-]+\.tmp$/),
      expect.stringMatching(/^remove \/vault\/docs\/\.photo\.png\.[0-9a-f-]+\.tmp$/),
    ]);
    expect(r.files.has('/vault/docs/photo.png')).toBe(false);
    expect(r.temps()).toEqual([]);
    expect(r.toasts()[0].title).toBe('Could not copy "photo.png"');
    expect(r.toasts()[0].message).toContain('EROFS');
  });

  it('error: a temp file that cannot be removed is named in the toast, with the failure that left it', async () => {
    const r: Rig = await rig(VAULT);
    r.fs.failNext('renameFile', new Error('EROFS: read-only file system'));
    r.fs.failNext('removeFile', new Error('EPERM: operation not permitted'));
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.has('/vault/docs/photo.png')).toBe(false);
    expect(r.toasts()[0].title).toBe('Could not copy "photo.png"');
    expect(r.toasts()[0].message).toContain('EROFS');
    expect(r.toasts()[0].message).toMatch(/the temp file \/vault\/docs\/\.photo\.png\.[0-9a-f-]+\.tmp could not be removed: EPERM/);
  });

  it('error: a destination the guarded write refuses (outside the vault bounds, or under a deny rule) is told by name', async () => {
    const r: Rig = await rig(VAULT);
    r.fs.failNext('writeBinaryFile', new Error('write refused: /vault/docs/photo.png is not under a listed vault'));
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(r.files.has('/vault/docs/photo.png')).toBe(false);
    expect(r.toasts()[0].title).toBe('Could not copy "photo.png"');
    expect(r.toasts()[0].message).toContain('write refused');
  });

  it('error: a destination outside the open vault is refused by the taken-name check before any byte is written', async () => {
    const r: Rig = await rig(VAULT);
    await r.dropFiles([file('photo.png', PNG)], '/elsewhere');
    expect(r.ops).toEqual([]);
    expect(r.toasts()[0].title).toBe('Could not copy "photo.png"');
    expect(r.toasts()[0].message).toContain('outside the vault');
  });

});

// ================================================================== the handler

describe('the HTML drop handler over the tree', () => {

  it('happy path: a drag carrying files over a folder row highlights that folder and asks for a copy', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs', type: 'folder' });
    const event: FakeDropEvent = dropEvent([fileItem(file('photo.png', PNG))]);
    r.handler.over(event);
    expect(get(r.treeState.dragOverPath)).toBe('/vault/docs');
    expect(event.prevented).toBe(true);
    expect(event.dataTransfer?.dropEffect).toBe('copy');
  });

  it('happy path: over a file row, the file\'s folder highlights', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs/readme.md', type: 'file' });
    r.handler.over(dropEvent([fileItem(file('photo.png', PNG))]));
    expect(get(r.treeState.dragOverPath)).toBe('/vault/docs');
  });

  it('happy path: over blank tree space, the vault root highlights', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt(null);
    r.handler.over(dropEvent([fileItem(file('photo.png', PNG))]));
    expect(get(r.treeState.dragOverPath)).toBe('/vault');
  });

  it('edge case: a drag carrying no files (text from the editor) is left to the browser: nothing highlights, nothing is prevented', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs', type: 'folder' });
    const event: FakeDropEvent = dropEvent([], ['text/plain']);
    r.handler.over(event);
    expect(get(r.treeState.dragOverPath)).toBeNull();
    expect(event.prevented).toBe(false);
  });

  it('edge case: a dropped text selection copies nothing', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs', type: 'folder' });
    const event: FakeDropEvent = dropEvent([], ['text/plain']);
    r.handler.drop(event);
    expect(event.prevented).toBe(false);
    expect(r.ops).toEqual([]);
  });

  it('happy path: leaving the tree clears the highlight', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs', type: 'folder' });
    r.handler.over(dropEvent([fileItem(file('photo.png', PNG))]));
    r.handler.leave({ relatedTarget: null, currentTarget: null });
    expect(get(r.treeState.dragOverPath)).toBeNull();
  });

  it('happy path: the drop clears the highlight', async () => {
    const r: Rig = await rig(VAULT);
    stubRowAt({ path: '/vault/docs', type: 'folder' });
    r.handler.over(dropEvent([fileItem(file('photo.png', PNG))]));
    await r.drop([fileItem(file('photo.png', PNG))], { path: '/vault/docs', type: 'folder' });
    expect(get(r.treeState.dragOverPath)).toBeNull();
  });

  it('error: a file item with no file behind it is refused with a notice', async () => {
    const r: Rig = await rig(VAULT);
    const empty: DroppedItem = { kind: 'file', getAsFile: (): null => null, webkitGetAsEntry: () => ({ isDirectory: false, name: 'ghost.png' }) };
    await r.drop([empty], { path: '/vault/docs', type: 'folder' });
    expect(r.toasts().map((t: Toast): string => t.kind)).toEqual(['notice']);
    expect(r.toasts()[0].title).toBe('File not copied');
    expect(r.toasts()[0].message).toContain('"ghost.png"');
    expect(r.ops).toEqual([]);
  });

});
