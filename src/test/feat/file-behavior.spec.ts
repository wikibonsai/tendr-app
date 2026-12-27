/**
 * file-behavior acceptance roster (gui-routing half; the kernel cases live in
 * @wikibonsai/synth-core) — one readable place that states, per scenario, what the
 * app does when you create / delete / rename / move / dup / desync a file, and how DOCTYPE
 * resolution drives placement + scaffold. Exercised against the REAL stack (real config core
 * + real caudex seeded by a real indexVault + real fileOps over a stateful in-mem fs). No
 * Svelte, no vi.fn stubs — every assertion hits real caudex resolution, so config-SHAPE or DI
 * drift breaks here where mocked unit specs stay green.
 *
 * See ./harness.ts for the wiring. The doctype fixture (DOC_TOML there) defines three
 * doctypes with DISTINCT attr sets so scaffold output proves which doctype resolved:
 *   default  → attrs [title]              at "/"
 *   index    → prefix "i.", attrs [title, summary]     at "/tree/index/"
 *   meeting  → suffix ".mtg", attrs [title, attendees] at "/meetings/"
 */
import { describe, it, expect, vi } from 'vitest';

import * as synthesis from '@wikibonsai/synth-core';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';
import { createOnDisk, deleteFromDisk, coordFsAdapter } from '$lib/gui/tools/tree/file/actions';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

// helpers

/** build a minimal FileSystemNode tree rooting at the vault, with the given folders */
function fileTree(vaultPath: string, folders: string[] = []): FileSystemNode {
  const root: FileSystemNode = {
    id: 'root', path: vaultPath, name: 'vault', type: 'folder', children: [], expanded: true,
  };
  for (const folder of folders) {
    root.children!.push({
      id: folder, path: `${vaultPath}/${folder}`, name: folder, type: 'folder', children: [], expanded: true,
    });
  }
  return root;
}

/** the coordinated fs adapter the file tree routes disk mutations through */
function coordAdapter(v: VaultHandle): ReturnType<typeof coordFsAdapter> {
  return coordFsAdapter(v.fs, { create: v.fileOps.create }, v.synth.cmd);
}

// ================================================================== file tree moves (cmd.move)

describe('a file tree move goes through the move command', () => {

  it('moves a note to a new folder and keeps the index on the new address', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/one.md': '# one\n', '/vault/sub/.keep': '' } });
    await coordAdapter(v).renameFile(`${v.vaultPath}/one.md`, `${v.vaultPath}/sub/one.md`, { replace: false });
    expect(v.files.has(`${v.vaultPath}/one.md`)).toBe(false);
    expect(v.files.has(`${v.vaultPath}/sub/one.md`)).toBe(true);
    expect(v.caudex.describeRef('one').uri).toBe(`${v.vaultPath}/sub/one.md`);
  });

  it('keeps a new extension: a note renamed to toml stays toml', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/one.md': '# one\n', '/vault/sub/.keep': '' } });
    await v.synth.cmd.move(`${v.vaultPath}/one.md`, `${v.vaultPath}/one.toml`);
    expect(v.files.has(`${v.vaultPath}/one.toml`)).toBe(true);
  });

  it('refuses an occupied address with the conflict class', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/one.md': 'a\n', '/vault/sub/two.md': 'b\n' } });
    await expect(coordAdapter(v).renameFile(`${v.vaultPath}/one.md`, `${v.vaultPath}/sub/two.md`, { replace: false }))
      .rejects.toBeInstanceOf(synthesis.DuplicateFilenameError);
  });

  it('refuses a source that is gone', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/one.md': 'a\n', '/vault/sub/.keep': '' } });
    await expect(coordAdapter(v).renameFile(`${v.vaultPath}/missing.md`, `${v.vaultPath}/sub/missing.md`, { replace: false }))
      .rejects.toThrow('no file at');
  });

});

// ================================================================== 5. create in a DOCTYPE DIR (file tree)

describe('create in a chosen folder via the file tree (createOnDisk + coordFsAdapter)', () => {

  it('a doctype-prefixed .md name is scaffolded IN the chosen folder (not relocated to the doctype dir)', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    const tree: FileSystemNode = fileTree(v.vaultPath, ['notes']);
    const made = await createOnDisk(
      coordAdapter(v), v.path, (): FileSystemNode => tree, `${v.vaultPath}/notes`, 'i.bar.md', 'file', undefined,
      (name: string, opts?: { parentDir?: string }) => v.fileOps.createDoc(name, opts),
    );
    expect(made).not.toBeNull();
    // the user's folder is authoritative (parentDir) — scaffolded IN /vault/notes, not /tree/index/
    expect(v.files.has('/vault/notes/i.bar.md')).toBe(true);
    const content: string = v.files.get('/vault/notes/i.bar.md') ?? '';
    expect(content).toContain(': summary');       // still scaffolded with the index doctype's attrs
    expect(v.caudex.describeRef('i.bar').uri).toBe('/vault/notes/i.bar.md');
  });

  it('a plain .md name writes a default-scaffolded file in the chosen folder', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    const tree: FileSystemNode = fileTree(v.vaultPath, ['notes']);
    const made = await createOnDisk(
      coordAdapter(v), v.path, (): FileSystemNode => tree, `${v.vaultPath}/notes`, 'plain.md', 'file', undefined,
      (name: string, opts?: { parentDir?: string }) => v.fileOps.createDoc(name, opts),
    );
    expect(made).not.toBeNull();
    expect(v.files.has('/vault/notes/plain.md')).toBe(true);
    const content: string = v.files.get('/vault/notes/plain.md') ?? '';
    // createFromFilename → default doctype keeps the exact name + stamps id/timestamps
    expect(content).toContain(': title');
    expect(content).toContain(': id');
    expect(content).not.toContain(': summary');
    expect(v.caudex.describeRef('plain').uri).toBe('/vault/notes/plain.md');
  });

});

describe('delete a folder (deleteFromDisk folder branch)', () => {

  it('removes every contained .md from fs + caudex and drops the dir', async () => {
    const v: VaultHandle = await setupVault();
    // two files in a folder, INDEXED via fileOps so caudex knows them
    await v.fileOps.createDoc('i.a', { parentDir: `${v.vaultPath}/box` });
    await v.fileOps.createDoc('i.b', { parentDir: `${v.vaultPath}/box` });
    expect(v.caudex.describeRef('i.a').uri).toBe('/vault/box/i.a.md');
    expect(v.caudex.describeRef('i.b').uri).toBe('/vault/box/i.b.md');

    const tree: FileSystemNode = fileTree(v.vaultPath, []);
    tree.children!.push({
      id: 'box', path: `${v.vaultPath}/box`, name: 'box', type: 'folder', expanded: true,
      children: [
        { id: 'a', path: '/vault/box/i.a.md', name: 'i.a.md', type: 'file' },
        { id: 'b', path: '/vault/box/i.b.md', name: 'i.b.md', type: 'file' },
      ],
    });
    // the adapter routes the folder through cmd.delete with recursive: its files are
    // index-cleaned in one batch and the dir goes to the trash as one item.
    await deleteFromDisk(coordAdapter(v), v.path, (): FileSystemNode => tree, `${v.vaultPath}/box`, 'folder');

    expect(v.files.has('/vault/box/i.a.md')).toBe(false);
    expect(v.files.has('/vault/box/i.b.md')).toBe(false);
    expect(v.caudex.describeRef('i.a').uri).toBeNull();     // no stale index entries
    expect(v.caudex.describeRef('i.b').uri).toBeNull();
    expect(await v.fs.exists('/vault/box')).toBe(false);   // the dir itself is gone (no files remain under it)
  });

});

/**
 * what the CREATE path actually uses. ripple-sync/create's createFromFileName calls
 * config.resolveDocType(filename) with ONLY the filename — no uri, no attrs. So on create,
 * ONLY the prefix arm is live: the attr and path arms (which need attrs / uri) can never
 * fire. A plain name dropped into a doctype's dir does NOT adopt that dir's doctype
 */
describe('doctype resolution through the CREATE path (prefix arm only)', () => {

  it('a PLAIN name created INSIDE a doctype dir does NOT adopt that doctype (path arm not wired into create)', async () => {
    // LIMITATION: createFromFilename passes only the filename to resolveDocType, so the file's
    // eventual /meetings/ location can't select the meeting doctype — it stays DEFAULT.
    const v: VaultHandle = await setupVault({ seed: { '/vault/meetings/.keep': '' } });
    const tree: FileSystemNode = fileTree(v.vaultPath, ['meetings']);
    const made = await createOnDisk(
      coordAdapter(v), v.path, (): FileSystemNode => tree, `${v.vaultPath}/meetings`, 'notes.md', 'file', undefined,
      (name: string, opts?: { parentDir?: string }) => v.fileOps.createDoc(name, opts),
    );
    expect(made).not.toBeNull();
    const content: string = v.files.get('/vault/meetings/notes.md') ?? '';
    expect(content).toContain(': title');
    expect(content).not.toContain(': attendees');   // meeting attrs NOT scaffolded → default doctype
  });

  it('a PREFIXED name DOES adopt its doctype on create (prefix arm is the one live arm)', async () => {
    // cross-ref: the "create with a doctype prefix (i.foo → index doctype)" block above proves
    // placement + attrs; here we pin that the CREATE path resolves i.foo → index via the prefix
    // arm even when dropped into an unrelated dir.
    const v: VaultHandle = await setupVault({ seed: { '/vault/meetings/.keep': '' } });
    const tree: FileSystemNode = fileTree(v.vaultPath, ['meetings']);
    const made = await createOnDisk(
      coordAdapter(v), v.path, (): FileSystemNode => tree, `${v.vaultPath}/meetings`, 'i.foo.md', 'file', undefined,
      (name: string, opts?: { parentDir?: string }) => v.fileOps.createDoc(name, opts),
    );
    expect(made).not.toBeNull();
    const content: string = v.files.get('/vault/meetings/i.foo.md') ?? '';
    expect(content).toContain(': summary');          // index attrs → prefix arm resolved index
    expect(content).not.toContain(': attendees');
  });

});

// ================================================================== rename refusals (cmd.rename → cmd.rename)

describe('rename refusals through the app adapter (the command owns the contract)', () => {

  it('an occupied destination throws DuplicateFilenameError end-to-end (dialog fields intact)', async () => {
    const v: VaultHandle = await setupVault({ seed: {
      '/vault/one.md': ': title :: One\n',
      '/vault/two.md': ': title :: Two\n',
    } });
    await expect(v.synth.cmd.rename('one', 'two')).rejects.toSatisfy((e: unknown): boolean => {
      expect(e).toBeInstanceOf(synthesis.DuplicateFilenameError);
      const dup: synthesis.DuplicateFilenameError = e as synthesis.DuplicateFilenameError;
      expect(dup.filename).toBe('two');
      expect(dup.existingUri).toBe('/vault/two.md');
      return true;
    });
    expect(v.files.has('/vault/one.md')).toBe(true);   // nothing applied
  });

  it('the overwrite recovery: delete the occupant, then the SAME rename lands (the dialog\'s "overwrite" choice)', async () => {
    const v: VaultHandle = await setupVault({ seed: {
      '/vault/one.md': ': title :: One\n',
      '/vault/two.md': ': title :: Two\n',
    } });
    await expect(v.synth.cmd.rename('one', 'two')).rejects.toBeInstanceOf(synthesis.DuplicateFilenameError);
    // FileTreeView's overwrite branch: index-consistent occupant removal, then retry
    await v.fileOps.delete('/vault/two.md');
    await v.synth.cmd.rename('one', 'two');
    expect(v.files.has('/vault/two.md')).toBe(true);
    expect(v.files.has('/vault/one.md')).toBe(false);
  });

  it('an unknown old name WINS over an occupied destination: name-not-found, not a duplicate', async () => {
    const v: VaultHandle = await setupVault({ seed: {
      '/vault/two.md': ': title :: Two\n',
    } });
    // 'missing' resolves nowhere while 'two' is occupied — there is no file to rename,
    // so the refusal is the plain unknown-name error, never the conflict dialog's class
    await expect(v.synth.cmd.rename('missing', 'two')).rejects.toSatisfy((e: unknown): boolean => {
      expect(e).not.toBeInstanceOf(synthesis.DuplicateFilenameError);
      expect((e as Error).message).toMatch(/no file named "missing"/);
      return true;
    });
    expect(v.files.has('/vault/two.md')).toBe(true);   // the occupant is untouched
  });

});

// ================================================================== DATA-LOSS GUARDS

describe('data-loss guards through the app stack (phase-3 fidelity)', () => {

  it('cmd.rename rewrites ONLY the declared files: the bystander stays byte-identical', async () => {
    const bystander: string = ': title :: Bystander\n'
                            + '\n'
                            + 'plain prose, no links.\n';
    const v: VaultHandle = await setupVault({ seed: {
      '/vault/target.md': ': title :: Target\n'
                        + '\n'
                        + 'body\n',
      '/vault/referrer.md': ': title :: Referrer\n'
                          + '\n'
                          + 'see [[target]]\n',
      '/vault/bystander.md': bystander,
    } });
    await v.synth.cmd.rename('target', 'retitled');
    expect(v.files.get('/vault/bystander.md')).toBe(bystander);          // byte-identical
    expect(v.files.get('/vault/referrer.md')).toContain('[[retitled]]');
    expect(v.files.has('/vault/target.md')).toBe(false);
    expect(v.files.has('/vault/retitled.md')).toBe(true);
  });

  it('a folder delete removes ONLY the folder: the sibling stays, on disk and in the index', async () => {
    const v: VaultHandle = await setupVault({ seed: {
      '/vault/box/in.md': ': title :: In\n',
      '/vault/keep.md': ': title :: Keep\n',
    }, delDest: (): synthesis.DelDest => 'rm' });
    await v.synth.cmd.delete('/vault/box', { as: 'uri', recursive: true });
    expect(v.files.has('/vault/box/in.md')).toBe(false);                 // the folder's file is gone
    expect(v.files.has('/vault/keep.md')).toBe(true);                    // the sibling stays
    expect(v.caudex.describeRef('keep').uri).toBe('/vault/keep.md');     // index intact
  });

  it('update returns EXACTLY what it wrote: buffer == disk, no divergence', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/note.md': ': title :: Note\n'
                        + '\n'
                        + 'old\n',
      },
    });
    const written: string = await v.fileOps.update(
      '/vault/note.md',
      ': title :: Note\n'
    + '\n'
    + 'new body\n',
    );
    expect(v.files.get('/vault/note.md')).toBe(written);
  });

  it('an external change to a DIRTY open doc never clobbers the buffer: conflict flagged, no sync', async () => {
    const syncFromDisk = vi.fn();
    const onConflict = vi.fn();
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/open.md': ': title :: Open\n'
                        + '\n'
                        + 'original\n',
      },
      hooks: {
        docs: {
          getOpenPaths: (): Map<string, string> => new Map([['tab1', '/vault/open.md']]),
          isDirty: (): boolean => true,                                  // unsaved edits live here
          getBuffer: (): string => 'unsaved edits\n',
          syncFromDisk,
          markDeletedByPath: vi.fn(),
          renameDocument: vi.fn(),
        },
        onConflict,
      },
    });
    v.files.set(
      '/vault/open.md',
      ': title :: Open\n'
    + '\n'
    + 'EXTERNAL overwrite\n',
    );
    await v.fileOps.handleExternalChanges([{ type: 'modify', path: '/vault/open.md' }]);
    expect(syncFromDisk).not.toHaveBeenCalled();                         // the buffer survives
    expect(onConflict).toHaveBeenCalledWith('/vault/open.md', 'tab1');   // the user decides
  });

  it('the same external change to a CLEAN open doc DOES refresh it from disk', async () => {
    const syncFromDisk = vi.fn();
    const onConflict = vi.fn();
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/open.md': ': title :: Open\n'
                        + '\n'
                        + 'original\n',
      },
      hooks: {
        docs: {
          getOpenPaths: (): Map<string, string> => new Map([['tab1', '/vault/open.md']]),
          isDirty: (): boolean => false,
          getBuffer: (): string => ': title :: Open\n'
                                 + '\n'
                                 + 'original\n',
          syncFromDisk,
          markDeletedByPath: vi.fn(),
          renameDocument: vi.fn(),
        },
        onConflict,
      },
    });
    const external: string = ': title :: Open\n'
                           + '\n'
                           + 'EXTERNAL update\n';
    v.files.set('/vault/open.md', external);
    await v.fileOps.handleExternalChanges([{ type: 'modify', path: '/vault/open.md' }]);
    expect(onConflict).not.toHaveBeenCalled();
    expect(syncFromDisk).toHaveBeenCalledTimes(1);
    expect(syncFromDisk.mock.calls[0][1]).toBe(external);                // disk bytes, exactly
  });

});
