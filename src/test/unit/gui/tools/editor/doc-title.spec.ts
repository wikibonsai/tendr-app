/**
 * the title line above the editor names the doc in the tab. A live doc is labeled through the
 * index, as every crumb is. A doc flagged deleted has no index node of its own (another file
 * may hold its name now), so it reads its own buffer. The Overwrite spec runs the real stack a
 * taken name's Overwrite runs through: real synth over an in-memory vault, the real documents
 * store wired as init wires it, the occupant deleted, the renamed note landed, and the tabs
 * followed as createFollowReplaced moves them
 */
import { describe, it, expect } from 'vitest';
import { get, writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';
import { wikirefs } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend, CONFIG_TOML, DOC_TOML } from '../../../../feat/harness';
import type { MemFs } from '../../../../feat/harness';
import { autoSaveOn, createDocumentsStore } from '$lib/gui/state/documents';
import { createFollowReplaced } from '$lib/gui/state/auto-close';
import type { MultiplexStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createOverwrite } from '$lib/gui/interact/name-conflict';
import { titleLine } from '$lib/gui/tools/editor/util/doc-title';
import type { TitleLineDoc } from '$lib/gui/tools/editor/util/doc-title';
import type { PathAdapter, PlatformAdapter } from '$lib/system/types';

/** an index label that names the file it was asked for */
function indexLabel(fname: string): string {
  return `index title of ${fname}`;
}

const titleMode = (): wikirefs.HtmlTextMode => 'title';
const filenameMode = (): wikirefs.HtmlTextMode => 'filename';

describe('titleLine: the doc in the tab', () => {

  it('happy path: a live doc shows the index label of its filename', () => {
    const doc: TitleLineDoc = { path: '/vault/a.md', filename: 'a.md', mkdn: ': title :: Alpha\n' };
    expect(titleLine(doc, indexLabel, titleMode)).toBe('index title of a');
  });

  it('happy path: no doc shows Untitled', () => {
    expect(titleLine(undefined, indexLabel, titleMode)).toBe('Untitled');
  });

  it('happy path: a doc flagged deleted shows its own title attr, not the index label at its name', () => {
    const doc: TitleLineDoc = {
      path: '/vault/editing/edit-delete-unsaved.md',
      filename: 'edit-delete-unsaved.md',
      mkdn: ': title :: edit-delete-unsaved\n\n# edit-delete-unsaved\n\ntyped\n',
      isDeleted: true,
    };
    expect(titleLine(doc, indexLabel, titleMode)).toBe('edit-delete-unsaved');
  });

  it('edge case: a doc flagged deleted without a title attr shows its filename, as the index titles such a file', () => {
    const doc: TitleLineDoc = {
      path: '/vault/check-c-new.md',
      filename: 'check-c-new.md',
      mkdn: ': id :: 0001\n\nbody\n',
      isDeleted: true,
    };
    expect(titleLine(doc, indexLabel, titleMode)).toBe('check-c-new');
  });

  it('happy path: in filename mode a doc flagged deleted shows its filename', () => {
    const doc: TitleLineDoc = {
      path: '/vault/editing/edit-delete-unsaved.md',
      filename: 'edit-delete-unsaved.md',
      mkdn: ': title :: Something Else\n',
      isDeleted: true,
    };
    expect(titleLine(doc, indexLabel, filenameMode)).toBe('edit-delete-unsaved');
  });

});

// ================================================================== the real stack: a taken name's Overwrite

type DocumentsStore = ReturnType<typeof createDocumentsStore>;

interface Rig {
  synth: synthesis.Synth;
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  /** open a clean tab on a vault file, as nav does */
  open(path: string): string;
  doc(id: string): MkdnDoc;
  /** the title line as the editor derives it: the index label in title mode */
  title(id: string): string;
  /** the taken name dialog's Overwrite, as the tree runs it: delete the occupant, flag its tabs */
  overwrite(occupant: string): Promise<void>;
  /** once the renamed note lands: the occupant's clean tabs follow it, or close when it has its own tab */
  followLanded(occupant: string, landed: string): Promise<void>;
}

interface RigOpts {
  /** the Auto save setting; on when unset */
  autoSave?: boolean;
}

async function rig(seed: Record<string, string>, opts: RigOpts = {}): Promise<Rig> {
  const fs: MemFs = createMemFs({ '/vault/config.toml': CONFIG_TOML, '/vault/t.doc.toml': DOC_TOML, ...seed });
  const path: PathAdapter = createMemPath();
  const told: string[] = [];
  const documents: DocumentsStore = createDocumentsStore(
    { fs, path } as unknown as PlatformAdapter,
    (title: string): void => { told.push(title); },
    (): boolean => autoSaveOn({ autoSave: opts.autoSave }),
  );
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const mainPane: string = get(multiplex).children[1].children[0].id;
  const synth: synthesis.Synth = synthesis.compose({ io: { fs, path }, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => '/vault',
    flushBuffers: documents.flushForPlan,
    delDest: (): synthesis.DelDest => 'trash',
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
    },
  });
  await synth.config.load('/vault');
  await synth.build();
  documents.setFileWrite(synth.file.update);
  documents.setFileRead((uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }));
  const remove = createOverwrite(
    synth,
    (title: string): void => { told.push(title); },
    (gone: { existingUri: string }): void => { documents.markDeletedByPath(gone.existingUri); },
  );
  const label: (fname: string) => string = wikirefs.getHtmlTextResolver(
    (fname: string): string | null => synth.caudex.describeRef(fname).title,
    titleMode,
  );
  return {
    synth, documents, multiplex,
    open: (p: string): string => {
      const id: string = documents.openMkdn({
        path: p, filename: twine.basename(p), mkdn: fs.files.get(p) as string,
        isDirty: false, lastModified: 0, lastSaved: 0,
      });
      multiplex.addItem(mainPane, id, 'Editor', twine.basename(p));
      return id;
    },
    doc: (id: string): MkdnDoc => get(documents)[id],
    title: (id: string): string => titleLine(get(documents)[id], label, titleMode),
    overwrite: async (occupant: string): Promise<void> => {
      expect(await remove({ filename: twine.filename(occupant), existingUri: occupant })).toBe(true);
      expect(told).toEqual([]);
    },
    followLanded: async (occupant: string, landed: string): Promise<void> => {
      await createFollowReplaced({
        documents,
        multiplex,
        activeNodeId: writable(mainPane),
        activeNodeIdWithEditor: writable(mainPane),
      })(occupant, landed);
    },
  };
}

describe('the title line after a taken name\'s Overwrite', () => {

  it('happy path: with Auto save off, the overwritten note\'s tab keeps its edits flagged deleted and its own title, while the index at its name holds the renamed note', async () => {
    const r: Rig = await rig({
      '/vault/editing/edit-delete-unsaved.md': ': title :: edit-delete-unsaved\n\n# edit-delete-unsaved\n',
      '/vault/editing/edit-close-view-1.md': ': title :: edit-close-view-1\n\n# edit-close-view-1\n',
    }, { autoSave: false });
    const id: string = r.open('/vault/editing/edit-delete-unsaved.md');
    r.documents.updateMkdn(id, ': title :: edit-delete-unsaved\n\n# edit-delete-unsaved\n\ntyped\n');
    await r.overwrite('/vault/editing/edit-delete-unsaved.md');
    await r.synth.cmd.rename('edit-close-view-1', 'edit-delete-unsaved');
    await r.followLanded('/vault/editing/edit-delete-unsaved.md', '/vault/editing/edit-delete-unsaved.md');
    expect(r.doc(id)).toMatchObject({ path: '/vault/editing/edit-delete-unsaved.md', isDeleted: true, isDirty: true });
    expect(r.synth.caudex.describeRef('edit-delete-unsaved').title).toBe('edit-close-view-1');
    expect(r.title(id)).toBe('edit-delete-unsaved');
  });

  it('happy path: a clean tab on the overwritten note follows to the renamed note and shows its title', async () => {
    const r: Rig = await rig({
      '/vault/editing/edit-delete-unsaved.md': ': title :: edit-delete-unsaved\n\n# edit-delete-unsaved\n',
      '/vault/editing/edit-close-view-1.md': ': title :: edit-close-view-1\n\n# edit-close-view-1\n',
    });
    const id: string = r.open('/vault/editing/edit-delete-unsaved.md');
    await r.overwrite('/vault/editing/edit-delete-unsaved.md');
    await r.synth.cmd.rename('edit-close-view-1', 'edit-delete-unsaved');
    await r.followLanded('/vault/editing/edit-delete-unsaved.md', '/vault/editing/edit-delete-unsaved.md');
    expect(r.doc(id)).toMatchObject({ path: '/vault/editing/edit-delete-unsaved.md', isDirty: false });
    expect(r.doc(id).isDeleted).toBe(false);
    expect(r.title(id)).toBe('edit-close-view-1');
  });

});
