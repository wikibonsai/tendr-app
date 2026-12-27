/**
 * the `.tendr` snapshot files follow the stores they hold. documents.json (the open tabs and
 * their unsaved edits) follows each edit within DOCUMENTS_SAVE_DELAY_MS, so a quit the close
 * guard never sees (Dock Quit, logout, shutdown, a crash) keeps the edits for the next launch;
 * settings.json and multiplex.json follow a layout or settings change within
 * LAYOUT_SAVE_DELAY_MS. Nothing is written while nothing changes.
 *
 * The rig is the editor rig (fixtures/editor-rig.ts) plus the settings store saving through
 * the state-file keeper, with the session wired as +page.svelte wires it: the session watches
 * the stores, so each store change reaches it
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

import { twine } from '@wikibonsai/synth-core';

import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';
import { createMemPath } from '../feat/harness';
import { createSession, DOCUMENTS_SAVE_DELAY_MS, LAYOUT_SAVE_DELAY_MS } from '$lib/gui/state/session';
import type { Session } from '$lib/gui/state/session';
import { createSettingsStore } from '$lib/gui/state/settings';
import { createStateFiles } from '$lib/gui/state/state-files';
import type { StateFiles } from '$lib/gui/state/state-files';
import type { PlatformAdapter } from '$lib/system/types';

afterEach(() => { vi.useRealTimers(); });

const SEED: Record<string, string> = {
  '/vault/a.md': 'a\n',
  '/vault/b.md': 'b\n',
};

interface SnapshotRig {
  r: EditorRig;
  session: Session;
  /** the `.tendr` files written, by name, in order */
  writes: string[];
}

/** the rig with the session watching its stores as the page's session does, settled past the first saves */
async function snapshotRig(): Promise<SnapshotRig> {
  const r: EditorRig = await editorRig({ seed: SEED });
  // a `.tendr` file lands by a rename over it (synth's raw write goes through a temp file) or a plain write
  const writes: string[] = [];
  const landed = (p: string): void => { if (twine.isWithinDir(p, CONFIG) && !p.endsWith('.tmp')) writes.push(twine.basename(p)); };
  const writeTextFile: EditorRig['fs']['writeTextFile'] = r.fs.writeTextFile;
  const renameFile: EditorRig['fs']['renameFile'] = r.fs.renameFile;
  r.fs.writeTextFile = async (p: string, content: string): Promise<void> => {
    landed(p);
    return writeTextFile(p, content);
  };
  r.fs.renameFile = async (from: string, to: string, opts: { replace: boolean }): Promise<void> => {
    landed(to);
    return renameFile(from, to, opts);
  };
  const platform: PlatformAdapter = { fs: r.fs, path: createMemPath() } as unknown as PlatformAdapter;
  const files: StateFiles = createStateFiles({
    exists: (p: string): Promise<boolean> => r.fs.exists(p),
    readTextFile: (p: string): Promise<string> => r.fs.readTextFile(p),
  });
  files.setWrite(r.synth.file.write);
  const settings = createSettingsStore(
    platform,
    { fail: (error: unknown): void => { r.told.push(`settings: ${twine.errMsg(error)}`); }, clear: (): void => {} },
    (title: string): void => { r.told.push(title); },
    (title: string): void => { r.told.push(title); },
    files,
  );
  const session: Session = createSession({
    getConfigPath: (): string => CONFIG,
    multiplex: r.multiplex,
    settings,
    documents: r.documents,
    loadSettings: (cp: string | undefined): Promise<void> => settings.load(cp as string),
    restoreSubsystems: (): void => {},
    hydrateDocuments: (cp: string | undefined): Promise<void> => r.documents.hydrate(cp as string),
    loadWorkspace: (): Promise<void> => r.layout.load(),
    loadActive: (): void => {},
    applyTheme: (): void => {},
    indexVault: (): void => {},
    saveSettings: (cp: string): Promise<void> => settings.persistTo(cp),
    persistDocuments: (cp: string): Promise<void> => r.documents.persist(cp),
    saveWorkspace: (): Promise<void> => r.layout.save(),
    saveActive: (): void => {},
    onError: (phase: 'load' | 'save', error: unknown): void => { throw new Error(`session ${phase}: ${twine.errMsg(error)}`); },
  });
  session.watch();
  await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS);
  writes.length = 0;
  return { r, session, writes };
}

/** a.md open in the main pane, the open's own saves settled */
async function opened(s: SnapshotRig): Promise<string> {
  const id: string = s.r.open('/vault/a.md');
  await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS);
  s.writes.length = 0;
  return id;
}

// ================================================================== documents.json follows each edit

describe('documents.json follows each edit', () => {

  it('happy path: an edit writes documents.json within the documents delay, and no layout file', async () => {
    vi.useFakeTimers();
    const s: SnapshotRig = await snapshotRig();
    const id: string = await opened(s);
    s.r.documents.updateMkdn(id, 'a edited\n');
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    expect(s.writes).toEqual(['documents.json']);
    expect(s.r.files.get(`${CONFIG}/documents.json`)).toContain('a edited');
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS);
    expect(s.writes).toEqual(['documents.json']);
    expect(s.r.told).toEqual([]);
  });

  it('happy path: a typing burst folds into one write after the last keystroke', async () => {
    vi.useFakeTimers();
    const s: SnapshotRig = await snapshotRig();
    const id: string = await opened(s);
    for (const text of ['a e\n', 'a ed\n', 'a edi\n', 'a edit\n']) {
      s.r.documents.updateMkdn(id, text);
      await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS / 2);
    }
    expect(s.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS / 2);
    expect(s.writes).toEqual(['documents.json']);
    expect(s.r.files.get(`${CONFIG}/documents.json`)).toContain('a edit');
  });

});

// ================================================================== the layout files keep their delay

describe('the layout files follow a layout change', () => {

  it('happy path: a new tab writes settings.json and multiplex.json after the layout delay, and not before', async () => {
    vi.useFakeTimers();
    const s: SnapshotRig = await snapshotRig();
    s.r.multiplex.addItem(s.r.main().children[0].id, 'graph-1', 'Graph', 'Graph');
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS - 1);
    expect(s.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.writes).toEqual(['settings.json', 'multiplex.json']);
    expect(s.r.files.get(`${CONFIG}/multiplex.json`)).toContain('graph-1');
    expect(s.r.told).toEqual([]);
  });

});

// ================================================================== nothing changed, nothing written

describe('nothing is written while nothing changes', () => {

  it('happy path: after a save, with no input, no further .tendr write happens', async () => {
    vi.useFakeTimers();
    const s: SnapshotRig = await snapshotRig();
    await s.session.save();
    s.writes.length = 0;
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 20);
    expect(s.writes).toEqual([]);
  });

});

// ================================================================== the close path

describe('the window close writes the whole snapshot', () => {

  it('happy path: an edit still inside its delay reaches documents.json through the close save, once', async () => {
    vi.useFakeTimers();
    const s: SnapshotRig = await snapshotRig();
    const id: string = await opened(s);
    s.r.documents.updateMkdn(id, 'a edited\n');
    await s.session.save();
    expect(s.writes).toEqual(['settings.json', 'documents.json', 'multiplex.json']);
    expect(s.r.files.get(`${CONFIG}/documents.json`)).toContain('a edited');
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 2);
    expect(s.writes).toEqual(['settings.json', 'documents.json', 'multiplex.json']);
  });

});
