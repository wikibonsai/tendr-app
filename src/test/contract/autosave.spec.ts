/**
 * the Auto save setting: on, an edit reaches disk on a debounce, on a tab switch, on close and
 * before a write plan; off, an edit stays in its tab until the user saves it (Cmd+S, "Keep
 * yours" on a conflict, Save As), and no path writes it on their behalf.
 *
 * The rig (fixtures/editor-rig.ts) is the real documents store, multiplex store and navigate
 * over the in-mem vault, with synth composed with the app's file op hooks
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';
import type { DocumentsStore } from '$lib/gui/context';
import { autoSaveOn, createDocumentsStore } from '$lib/gui/state/documents';
import { createSession, DOCUMENTS_SAVE_DELAY_MS } from '$lib/gui/state/session';
import type { Session } from '$lib/gui/state/session';
import { closeSave } from '$lib/gui/close-save';
import { createConflictActions } from '$lib/gui/tools/editor/conflict';
import type { ConflictActions } from '$lib/gui/tools/editor/conflict';
import { createMemPath } from '../feat/harness';
import type { PlatformAdapter } from '$lib/system/types';

afterEach(() => { vi.useRealTimers(); });

const SEED: Record<string, string> = {
  '/vault/a.md': 'a [[b]]\n',
  '/vault/b.md': 'b\n',
};

/** a.md open in the main pane with an unsaved edit, under the given Auto save setting */
async function edited(autoSave: boolean): Promise<{ r: EditorRig; id: string }> {
  const r: EditorRig = await editorRig({ seed: SEED });
  r.setAutoSave(autoSave);
  const id: string = r.open('/vault/a.md');
  r.documents.updateMkdn(id, 'a [[b]] edited\n');
  return { r, id };
}

/** the conflict banner's choices over the rig, as the editor builds them */
function conflictActions(r: EditorRig): ConflictActions {
  return createConflictActions({
    documents: r.documents,
    read: (uri: string): Promise<{ content: string }> => r.synth.cmd.read(uri, { as: 'uri' }),
    stat: r.fs.stat,
    conflicts: r.conflicts,
    fail: (title: string): void => { r.told.push(title); },
  });
}

// ================================================================== the setting

describe('the Auto save setting', () => {

  it('happy path: it is on until the settings say otherwise', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    expect(r.documents.isAutoSave()).toBe(true);
    expect(autoSaveOn({})).toBe(true);
    expect(autoSaveOn({ autoSave: true })).toBe(true);
  });

  it('happy path: the settings switch it off', () => {
    expect(autoSaveOn({ autoSave: false })).toBe(false);
  });

  it('happy path: on, the autosave tick writes the edit', async () => {
    vi.useFakeTimers();
    const { r, id } = await edited(true);
    r.documents.scheduleSave(id);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.files.get('/vault/a.md')).toContain('a [[b]] edited');
    expect(r.doc(id).isDirty).toBe(false);
  });

  it('happy path: on, a tab switch writes the edit', async () => {
    const { r, id } = await edited(true);
    await r.documents.flush(id);
    expect(r.files.get('/vault/a.md')).toContain('a [[b]] edited');
  });

});

// ================================================================== off: no write without an explicit save

describe('with Auto save off, an edit stays in its tab until an explicit save', () => {

  /** `run` is one path that writes buffers on the user's behalf; off, it leaves disk and tab alone */
  const keepsTheEdit = (run: (r: EditorRig, id: string) => Promise<void>) => async (): Promise<void> => {
    const { r, id } = await edited(false);
    await run(r, id);
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.doc(id).mkdn).toBe('a [[b]] edited\n');
    expect(r.told).toEqual([]);
  };

  it('happy path: the autosave tick', keepsTheEdit(async (r: EditorRig, id: string): Promise<void> => {
    vi.useFakeTimers();
    r.documents.scheduleSave(id);
    await vi.advanceTimersByTimeAsync(10_000);
  }));

  it('happy path: a tab switch (the editor unmount flush)', keepsTheEdit(async (r: EditorRig, id: string): Promise<void> => {
    await r.documents.flush(id);
  }));

  it('happy path: a vault switch flush (flushAll)', keepsTheEdit(async (r: EditorRig): Promise<void> => {
    await r.documents.flushAll();
  }));

  it('happy path: the window close save (closeSave: flushAll, then the snapshot)', keepsTheEdit(async (r: EditorRig): Promise<void> => {
    await closeSave({ flushBuffers: r.documents.flushAll, saveSnapshot: (): Promise<void> => r.documents.persist(CONFIG) });
  }));

  it('happy path: a write plan\'s pre-flush (flushForPlan)', keepsTheEdit(async (r: EditorRig): Promise<void> => {
    await r.documents.flushForPlan();
  }));

  it('happy path: a rename of another note', keepsTheEdit(async (r: EditorRig): Promise<void> => {
    r.files.set('/vault/c.md', 'c\n');
    await r.synth.file.handleExternalChanges([{ type: 'create', path: '/vault/c.md' }]);
    await r.synth.cmd.rename('c', 'c2');
    expect(r.files.has('/vault/c2.md')).toBe(true);
  }));

  it('edge case: the tick armed while the setting was on does not fire after it is switched off', async () => {
    vi.useFakeTimers();
    const { r, id } = await edited(true);
    r.documents.scheduleSave(id);
    r.setAutoSave(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(r.doc(id).isDirty).toBe(true);
  });

  it('edge case: a rename of the linked note rewrites the link on disk; the unsaved tab keeps its text, and its next save meets the conflict banner', async () => {
    const { r, id } = await edited(false);
    await r.synth.cmd.rename('b', 'b2');
    expect(r.files.get('/vault/a.md')).toBe('a [[b2]]\n');
    expect(r.doc(id).mkdn).toBe('a [[b]] edited\n');
    expect(r.doc(id).isDirty).toBe(true);
    await r.documents.save(id);
    expect(r.files.get('/vault/a.md')).toBe('a [[b2]]\n');
    expect(r.doc(id).isDirty).toBe(true);
    expect(get(r.conflicts).map((c: { itemId: string }): string => c.itemId)).toEqual([id]);
  });

  it('edge case: following a link from the unsaved tab opens the note beside it', async () => {
    const { r, id } = await edited(false);
    await r.navigate.openFilePath('/vault/b.md');
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(r.doc(id).path).toBe('/vault/a.md');
    expect(r.doc(id).mkdn).toBe('a [[b]] edited\n');
    expect(r.paneOf('/vault/b.md')?.itemIds).toHaveLength(2);
  });

  it('edge case: a heading clicked into existence lands in the unsaved tab, not on disk', async () => {
    const { r, id } = await edited(false);
    await r.navigate.openByFilename('a', { header: 'new', createHeader: true });
    expect(r.doc(id).mkdn).toBe('a [[b]] edited\n'
                              + '\n'
                              + '## new\n');
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(r.told).toEqual([]);
  });

  it('happy path: an explicit save (Cmd+S) writes the edit', async () => {
    const { r, id } = await edited(false);
    await r.documents.save(id);
    expect(r.files.get('/vault/a.md')).toContain('a [[b]] edited');
    expect(r.doc(id).isDirty).toBe(false);
  });

  it('happy path: "Keep yours" on a conflict writes the edit, an explicit choice', async () => {
    const { r, id } = await edited(false);
    r.files.set('/vault/a.md', 'a [[b]] outside\n');
    await r.synth.file.handleExternalChanges([{ type: 'modify', path: '/vault/a.md' }]);
    expect(get(r.conflicts)).toHaveLength(1);
    await conflictActions(r).keepLocal(id);
    expect(r.files.get('/vault/a.md')).toContain('a [[b]] edited');
    expect(r.doc(id).isDirty).toBe(false);
    expect(get(r.conflicts)).toEqual([]);
  });

  it('error: a failed explicit save tells the user and keeps the edit in its tab', async () => {
    const { r, id } = await edited(false);
    r.fs.writeTextFile = async (): Promise<void> => { throw new Error('ENOSPC: no space left on device'); };
    await r.documents.save(id);
    expect(r.told).toEqual(['Could not save "a.md"']);
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.doc(id).mkdn).toBe('a [[b]] edited\n');
  });

});

// ================================================================== off: the window close keeps the edit

describe('with Auto save off, the window close keeps the unsaved edit for the next launch', () => {

  it('happy path: the snapshot holds the edit and a restart restores it, still unsaved', async () => {
    const { r, id } = await edited(false);
    await closeSave({ flushBuffers: r.documents.flushAll, saveSnapshot: (): Promise<void> => r.documents.persist(CONFIG) });
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    const next: DocumentsStore = createDocumentsStore(
      { fs: r.fs, path: createMemPath() } as unknown as PlatformAdapter, (t: string): void => { r.told.push(t); }, (): boolean => false);
    next.setFileRead((uri: string): Promise<{ content: string }> => r.synth.cmd.read(uri, { as: 'uri' }));
    await next.hydrate(CONFIG);
    expect(get(next)[id].isDirty).toBe(true);
    expect(get(next)[id].mkdn).toBe('a [[b]] edited\n');
    expect(r.told).toEqual([]);
  });

});

// ================================================================== the restore file after a quit the close guard never sees

describe('the restore file follows each edit, so a quit the close guard never sees keeps the edit', () => {

  /** the session's documents.json save as +page.svelte wires it: each documents store change schedules it */
  function followEdits(r: EditorRig): void {
    const session: Session = createSession({
      getConfigPath: (): string => CONFIG,
      multiplex: r.multiplex,
      settings: r.settings,
      documents: r.documents,
      loadSettings: async (): Promise<void> => {},
      restoreSubsystems: (): void => {},
      hydrateDocuments: async (): Promise<void> => {},
      loadWorkspace: async (): Promise<void> => {},
      loadActive: (): void => {},
      applyTheme: (): void => {},
      indexVault: (): void => {},
      saveSettings: async (): Promise<void> => {},
      persistDocuments: (cp: string): Promise<void> => r.documents.persist(cp),
      saveWorkspace: async (): Promise<void> => {},
      saveActive: (): void => {},
      onError: (phase: 'load' | 'save', error: unknown): void => { throw new Error(`session ${phase}: ${twine.errMsg(error)}`); },
    });
    session.watch();
  }

  /** the next launch over the same disk: fresh stores, the snapshot hydrated, the setting as given */
  async function relaunch(r: EditorRig, autoSave: boolean): Promise<EditorRig> {
    const next: EditorRig = await editorRig({ over: r });
    next.setAutoSave(autoSave);
    await next.documents.hydrate(CONFIG);
    return next;
  }

  it('happy path: with Auto save off, the edit is in the restore file within the documents delay, and the note is untouched', async () => {
    vi.useFakeTimers();
    const { r } = await edited(false);
    followEdits(r);
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    expect(r.files.get(`${CONFIG}/documents.json`)).toContain('a [[b]] edited');
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(r.told).toEqual([]);
  });

  it('happy path: with Auto save off, the next launch restores the edit, still unsaved and not written into the note', async () => {
    vi.useFakeTimers();
    const { r, id } = await edited(false);
    followEdits(r);
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    const next: EditorRig = await relaunch(r, false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(next.doc(id).isDirty).toBe(true);
    expect(next.doc(id).mkdn).toBe('a [[b]] edited\n');
    expect(next.files.get('/vault/a.md')).toBe('a [[b]]\n');
    expect(next.told).toEqual([]);
  });

  it('happy path: with Auto save on, the next launch writes the restored edit into the note on the autosave tick', async () => {
    vi.useFakeTimers();
    const { r, id } = await edited(true);
    followEdits(r);
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    expect(r.files.get('/vault/a.md')).toBe('a [[b]]\n');
    const next: EditorRig = await relaunch(r, true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(next.files.get('/vault/a.md')).toContain('a [[b]] edited');
    expect(next.doc(id).isDirty).toBe(false);
    expect(next.told).toEqual([]);
  });

  it('edge case: with Auto save on, a restored edit whose note changed while the app was closed meets the conflict banner, and the note keeps the outside text', async () => {
    vi.useFakeTimers();
    const { r, id } = await edited(true);
    followEdits(r);
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    r.files.set('/vault/a.md', 'a [[b]] outside\n');
    const next: EditorRig = await relaunch(r, true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(next.files.get('/vault/a.md')).toBe('a [[b]] outside\n');
    expect(next.doc(id).isDirty).toBe(true);
    expect(next.doc(id).mkdn).toBe('a [[b]] edited\n');
    expect(get(next.conflicts).map((c: { itemId: string }): string => c.itemId)).toEqual([id]);
  });

});

// ================================================================== on: the paths that write

describe('with Auto save on, following a link from an unsaved tab', () => {

  it('happy path: writes the edit and opens the note in that tab', async () => {
    const { r, id } = await edited(true);
    await r.navigate.openFilePath('/vault/b.md');
    expect(r.files.get('/vault/a.md')).toContain('a [[b]] edited');
    expect(r.doc(id).path).toBe('/vault/b.md');
    expect(r.paneOf('/vault/b.md')?.itemIds).toHaveLength(1);
  });

});
