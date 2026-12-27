/**
 * the editor surface over an in-mem vault: the real documents store, multiplex store and
 * navigate, wired as init.ts wires them, over synth composed with the app's file op hooks
 * (open docs sync, the conflict banner, the write plan's buffer pre-flush) and the layout
 * persisted through the same multiplex.json storage the workspace uses.
 *
 * A rig built `over` another shares its disk and index and gets fresh stores, the way a
 * restart does; the file op hooks follow the newest rig's documents store
 */
import { vi } from 'vitest';
import { get, writable } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend, CONFIG_TOML, DOC_TOML } from '../../feat/harness';
import type { MemFs } from '../../feat/harness';
import type { DocumentsStore, MultiplexStore, SettingsStore } from '$lib/gui/context';
import { autoSaveOn, createDocumentsStore } from '$lib/gui/state/documents';
import type { FileConflict } from '$lib/gui/state';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createNavigate } from '$lib/gui/interact/nav/nav-file';
import type { Navigate } from '$lib/gui/interact/nav/nav-file';
import { createStateFiles } from '$lib/gui/state/state-files';
import type { StateFiles } from '$lib/gui/state/state-files';
import { createAddDoc } from '$lib/gui/synth-adapters';
import { raiseConflict } from '$lib/gui/tools/editor/conflict';
import { createFsStorage, createWorkspacePersistence } from '$lib/gui/workspace/workspace';
import type { WorkspacePersistence } from '$lib/gui/workspace/workspace';
import type { PathAdapter, PlatformAdapter } from '$lib/system/types';

export const VAULT: string = '/vault';
export const CONFIG: string = '/vault/.tendr';

/** the settings the documents store and navigate read */
export interface RigSettings {
  path: string;
  autoSave?: boolean;
  wikilinks: WikilinkSettings;
}

export interface EditorRig {
  fs: MemFs;
  files: Map<string, string>;
  synth: synthesis.Synth;
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  navigate: Navigate;
  /** the focused pane and the last pane that held an editor, as View.syncActive tracks them */
  activeNodeId: Writable<string>;
  activeNodeIdWithEditor: Writable<string>;
  /** titles of the failures the user was told about (the toast store's fail) */
  told: string[];
  /** the conflict banners raised, through build.ts's onConflict */
  conflicts: Writable<FileConflict[]>;
  /** the layout file the workspace keeps in .tendr/multiplex.json */
  layout: WorkspacePersistence;
  /** the main column: the fixed node between the two sidebars */
  main(): MultiplexNode;
  /** the view under the main column that holds an open tab on `path`, if any */
  paneOf(path: string): MultiplexNode | null;
  /** open a clean tab on a vault file in the first main pane and focus that pane, as a tree click does */
  open(path: string): string;
  doc(id: string): MkdnDoc;
  /** the user clicks into a pane: View.syncActive moves both focus pointers to it */
  focusPane(nodeId: string): void;
  /** the settings store the documents store and navigate read */
  settings: Readable<RigSettings>;
  /** the editor setting Auto save, set in the settings store the documents store and navigate read */
  setAutoSave(on: boolean): void;
  /** the synth's hook target: the newest rig over this disk */
  hooked: { rig?: EditorRig };
}

export interface EditorRigOpts {
  /** vault files (path -> content), merged over the config fixtures */
  seed?: Record<string, string>;
  /** build over this rig's disk and index with fresh stores, the way a restart does */
  over?: EditorRig;
}

export async function editorRig(opts: EditorRigOpts = {}): Promise<EditorRig> {
  const told: string[] = [];
  const conflicts: Writable<FileConflict[]> = writable([]);
  const fs: MemFs = opts.over?.fs ?? createMemFs({ [`${VAULT}/config.toml`]: CONFIG_TOML, [`${VAULT}/t.doc.toml`]: DOC_TOML, ...(opts.seed ?? {}) });
  const path: PathAdapter = createMemPath();
  const platform: PlatformAdapter = { fs, path } as unknown as PlatformAdapter;
  const settings: Writable<RigSettings> = writable({ path: VAULT, wikilinks: { alwaysNewTab: false } });
  const documents: DocumentsStore = createDocumentsStore(
    platform,
    (title: string): void => { told.push(title); },
    (): boolean => autoSaveOn(get(settings)),
  );
  const hooked: { rig?: EditorRig } = opts.over?.hooked ?? {};
  const docs = (): DocumentsStore => (hooked.rig as EditorRig).documents;
  const synth: synthesis.Synth = opts.over?.synth ?? synthesis.compose({ io: { fs, path }, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => VAULT,
    flushBuffers: (): Promise<void> => docs().flushForPlan(),
    hooks: {
      docs: {
        getOpenPaths: (): Map<string, string> => {
          const open: Map<string, string> = new Map();
          for (const [id, d] of Object.entries(get(docs()))) if (d.path) open.set(id, d.path);
          return open;
        },
        syncFromDisk: (id: string, content: string, mtime: number): void => docs().syncFromDisk(id, content, mtime),
        markDeletedByPath: (p: string): void => docs().markDeletedByPath(p),
        isDirty: (id: string): boolean => get(docs())[id]?.isDirty ?? false,
        getBuffer: (id: string): string | undefined => get(docs())[id]?.mkdn,
        renameDocument: (o: string, n: string): void => docs().renameDocument(o, n),
      },
      onConflict: (p: string, itemId: string): void => raiseConflict((hooked.rig as EditorRig).conflicts, p, itemId),
    },
  });
  if (!opts.over) {
    await synth.config.load(VAULT);
    await synth.build();
  }
  documents.setFileWrite(synth.file.update);
  documents.setFileRead((uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }));
  documents.setStateWrite(synth.file.write);
  const multiplex: MultiplexStore = createMultiplexStore((keep: Set<string>): string[] => documents.pruneExcept(keep));
  const activeNodeId: Writable<string> = writable('');
  const activeNodeIdWithEditor: Writable<string> = writable('');
  const navigate: Navigate = createNavigate({
    cmd: synth.cmd,
    platform,
    caudex: synth.caudex,
    documents,
    multiplex,
    settings: settings as unknown as SettingsStore,
    activeNodeIdWithEditor,
    activeNodeId,
    fileOps: {
      createDoc: createAddDoc({
        cmd: synth.cmd,
        resolveDocType: (filename: string): string | undefined => synth.config.resolveDocType(filename),
        daily: {
          docTypeOpts: synth.config.docTypeOpts,
          dailyDoctype: (): string | undefined => undefined,
          resolveUri: (name: string): string | null => synth.caudex.describeRef(name).uri,
        },
      }),
      update: synth.file.update,
    },
    fail: (title: string): void => { told.push(title); },
  });
  const files: StateFiles = createStateFiles({
    exists: (p: string): Promise<boolean> => fs.exists(p),
    readTextFile: (p: string): Promise<string> => fs.readTextFile(p),
  });
  files.setWrite(synth.file.write);
  const layout: WorkspacePersistence = createWorkspacePersistence({
    storage: createFsStorage(platform, CONFIG, { fail: vi.fn(), clear: vi.fn() }, files),
    model: multiplex,
    viewStates: { dump: (): Record<string, unknown> => ({}), restore: (): void => {} },
    report: (title: string): void => { told.push(title); },
  });
  const main = (): MultiplexNode => get(multiplex).children[1];
  function focusPane(nodeId: string): void {
    activeNodeId.set(nodeId);
    activeNodeIdWithEditor.set(nodeId);
  }
  function paneOf(p: string): MultiplexNode | null {
    for (const [id, d] of Object.entries(get(documents))) {
      if (d.path !== p) continue;
      const node: MultiplexNode | null = multiplex.findNodeWithItem(id);
      if (node && multiplex.isDescendentOfFixed(node.id) === 'main') return node;
    }
    return null;
  }
  function open(p: string): string {
    const id: string = documents.openMkdn({
      path: p, filename: twine.basename(p), mkdn: fs.files.get(p) as string,
      isDirty: false, lastModified: 0, lastSaved: 0,
    });
    const pane: MultiplexNode = main().children[0];
    multiplex.addItem(pane.id, id, 'Editor', twine.basename(p));
    focusPane(pane.id);
    return id;
  }
  function setAutoSave(on: boolean): void {
    settings.update((s: RigSettings): RigSettings => ({ ...s, autoSave: on }));
  }
  const rig: EditorRig = {
    fs, files: fs.files, synth, documents, multiplex, navigate, activeNodeId, activeNodeIdWithEditor, told, conflicts, layout,
    main, paneOf, open, doc: (id: string): MkdnDoc => get(documents)[id], focusPane, settings, setAutoSave, hooked,
  };
  hooked.rig = rig;
  return rig;
}
