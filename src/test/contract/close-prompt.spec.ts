/**
 * closing a tab, a pane or a vault with unsaved edits: with Auto save on the edit saves on
 * close; with it off closing a tab or a vault asks (Save, Discard, Save a copy, Cancel) for
 * each unsaved tab, and Close View asks one question for the whole pane (Save and close,
 * Close without saving, Cancel). A tab whose file is gone asks to save a copy instead. Cancel
 * anywhere keeps every tab with its edits. A tab closed before quitting stays closed: the next
 * launch's vault switch asks nothing about it. Whatever the answer, a closed focused tab hands
 * focus to the tab after it, or the tab before it when it was the last.
 *
 * The rig (fixtures/editor-rig.ts) is the real documents store, multiplex store and navigate
 * over the in-mem vault, and a restart runs the real session's save and load over it; the
 * confirm modal is scripted per case
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';
import { closeGuardDocs, confirmCloseTabs, confirmCloseView, saveTab } from '$lib/gui/close-tab';
import type { CloseGuardConfirm, CloseGuardPlatform, CloseGuardVault } from '$lib/gui/close-tab';
import { CONFIRM_GROUPS, CONFIRM_TYPES, createConfirm } from '$lib/gui/interact/confirm';
import type { ConfirmController, ConfirmRequest } from '$lib/gui/interact/confirm';
import { createSession } from '$lib/gui/state/session';
import type { Session } from '$lib/gui/state/session';

const SEED: Record<string, string> = {
  '/vault/a.md': 'a\n',
  '/vault/b.md': 'b\n',
};

/** the confirm modal answering the scripted choices in order; one more question than scripted fails the case */
interface ScriptedConfirm extends CloseGuardConfirm {
  asked: ConfirmRequest[];
}

function scripted(...choices: string[]): ScriptedConfirm {
  const asked: ConfirmRequest[] = [];
  return {
    asked,
    ask: async (req: ConfirmRequest): Promise<string> => {
      asked.push(req);
      const choice: string | undefined = choices.shift();
      if (choice === undefined) throw new Error(`no choice scripted for a "${req.type}" question`);
      return choice;
    },
  };
}

/** the host pieces the guard needs: the rig's disk, and a Save As picker answering `savePath` */
function host(r: EditorRig, savePath: string | null = null): CloseGuardPlatform {
  return {
    fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
    dialog: { save: async (): Promise<string | null> => savePath },
  };
}

function vault(r: EditorRig): CloseGuardVault {
  return { root: '/vault', create: r.synth.file.create };
}

/** a.md open with an unsaved edit under the given Auto save setting */
async function edited(autoSave: boolean): Promise<{ r: EditorRig; id: string }> {
  const r: EditorRig = await editorRig({ seed: SEED });
  r.setAutoSave(autoSave);
  const id: string = r.open('/vault/a.md');
  r.documents.updateMkdn(id, 'a edited\n');
  return { r, id };
}

/** the tab's ✕ or Cmd+W: the guard, then the tab leaves the pane */
async function closeTab(r: EditorRig, id: string, confirm: CloseGuardConfirm, savePath: string | null = null): Promise<boolean> {
  const ok: boolean = await confirmCloseTabs([id], closeGuardDocs(r.documents), confirm, host(r, savePath), vault(r));
  if (!ok) return false;
  const pane: MultiplexNode = r.multiplex.findNodeWithItem(id) as MultiplexNode;
  r.multiplex.rmItem(pane.id, id);
  return true;
}

// ================================================================== Auto save on

describe('closing a tab with unsaved edits, Auto save on', () => {

  it('happy path: closes without asking; the edit is written by the tab\'s own flush', async () => {
    const { r, id } = await edited(true);
    const confirm: ScriptedConfirm = scripted();
    expect(await closeTab(r, id, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

});

// ================================================================== Auto save off: the unsaved dialog

describe('closing a tab with unsaved edits, Auto save off', () => {

  it('happy path: asks with Cancel, Save a copy, Discard and Save', async () => {
    const { r, id } = await edited(false);
    const confirm: ScriptedConfirm = scripted('cancel');
    await closeTab(r, id, confirm);
    expect(confirm.asked).toHaveLength(1);
    expect(confirm.asked[0].type).toBe('unsaved-close');
    expect(confirm.asked[0].message).toBe('"a.md" has unsaved edits. Save them before closing?');
    expect(confirm.asked[0].actions.map((a: { value: string }): string => a.value)).toEqual(['cancel', 'copy', 'discard', 'save']);
    expect(confirm.asked[0].proceed).toBe('save');
    expect(confirm.asked[0].dismiss).toBe('cancel');
  });

  it('happy path: Save writes the edit and closes', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('save'))).toBe(true);
    expect(r.files.get('/vault/a.md')).toContain('a edited');
    expect(r.doc(id).isDirty).toBe(false);
    expect(r.multiplex.findNodeWithItem(id)).toBeNull();
  });

  it('happy path: Discard closes without writing, and the edit is gone', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('discard'))).toBe(true);
    expect(r.files.get('/vault/a.md')).toBe('a\n');
    expect(r.doc(id).mkdn).toBe('a\n');
    expect(r.doc(id).isDirty).toBe(false);
    expect(r.multiplex.findNodeWithItem(id)).toBeNull();
  });

  it('happy path: Save a copy writes the copy where the picker says and closes; the note keeps its disk bytes', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('copy'), '/elsewhere/a-copy.md')).toBe(true);
    expect(r.files.get('/elsewhere/a-copy.md')).toBe('a edited\n');
    expect(r.files.get('/vault/a.md')).toBe('a\n');
    expect(r.doc(id).mkdn).toBe('a\n');
    expect(r.doc(id).isDirty).toBe(false);
    expect(r.multiplex.findNodeWithItem(id)).toBeNull();
  });

  it('happy path: Cancel keeps the tab with its edit; nothing is written', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('cancel'))).toBe(false);
    expect(r.files.get('/vault/a.md')).toBe('a\n');
    expect(r.doc(id).mkdn).toBe('a edited\n');
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
  });

  it('edge case: a copy saved inside the vault lands through file ops, so the index knows it', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('copy'), '/vault/a-copy.md')).toBe(true);
    expect(r.files.get('/vault/a-copy.md')).toBe('a edited\n');
    expect(r.synth.caudex.describeRef('a-copy').uri).toBe('/vault/a-copy.md');
  });

  it('edge case: a cancelled Save As picker keeps the tab', async () => {
    const { r, id } = await edited(false);
    expect(await closeTab(r, id, scripted('copy'), null)).toBe(false);
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
  });

  it('edge case: a clean tab closes without asking', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.open('/vault/a.md');
    const confirm: ScriptedConfirm = scripted();
    expect(await closeTab(r, id, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a tool tab, with no doc behind it, closes without asking', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const confirm: ScriptedConfirm = scripted();
    expect(await confirmCloseTabs(['graph-tab'], closeGuardDocs(r.documents), confirm, host(r), vault(r))).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a tab whose file is gone asks to save a copy, not the unsaved question', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    const confirm: ScriptedConfirm = scripted('close');
    expect(await closeTab(r, id, confirm)).toBe(true);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['deleted-close']);
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

  it('edge case: a gone tab whose text is saved in a copy (Cmd+S) closes without asking', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    await saveTab(id, closeGuardDocs(r.documents), host(r, '/vault/copy.md'), vault(r));
    const confirm: ScriptedConfirm = scripted();
    expect(await closeTab(r, id, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
    expect(r.files.get('/vault/copy.md')).toBe('a edited\n');
    expect(r.files.has('/vault/a.md')).toBe(false);
  });

  it('edge case: a gone tab typed in since its copy asks to save a copy again', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    await saveTab(id, closeGuardDocs(r.documents), host(r, '/elsewhere/copy.md'), vault(r));
    r.documents.updateMkdn(id, 'a edited\n'
                             + 'and more\n');
    const confirm: ScriptedConfirm = scripted('cancel');
    expect(await closeTab(r, id, confirm)).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['deleted-close']);
  });

  it('edge case: a gone tab whose copy landed in the vault is that note now: typed in since, it asks about unsaved edits', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    await saveTab(id, closeGuardDocs(r.documents), host(r, '/vault/copy.md'), vault(r));
    expect(get(r.documents)[id]).toMatchObject({ path: '/vault/copy.md', filename: 'copy.md', isDeleted: false, isDirty: false });
    r.documents.updateMkdn(id, 'a edited\n'
                             + 'and more\n');
    const confirm: ScriptedConfirm = scripted('cancel');
    expect(await closeTab(r, id, confirm)).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['unsaved-close']);
  });

  it('edge case: a scratch tab never based on disk is dropped on Discard', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.documents.newDocument();
    r.documents.updateMkdn(id, 'scratch\n');
    expect(await confirmCloseTabs([id], closeGuardDocs(r.documents), scripted('discard'), host(r), vault(r))).toBe(true);
    expect(get(r.documents)[id]).toBeUndefined();
  });

  it('error: a Save whose write fails tells the user and keeps the tab', async () => {
    const { r, id } = await edited(false);
    r.fs.writeTextFile = async (): Promise<void> => { throw new Error('ENOSPC: no space left on device'); };
    expect(await closeTab(r, id, scripted('save'))).toBe(false);
    expect(r.told).toEqual(['Could not save "a.md"']);
    expect(r.doc(id).isDirty).toBe(true);
    expect(r.multiplex.findNodeWithItem(id)).not.toBeNull();
  });

  it('error: a copy onto a vault file that exists refuses with its message, and that file keeps its bytes', async () => {
    const { r, id } = await edited(false);
    await expect(closeTab(r, id, scripted('copy'), '/vault/b.md')).rejects.toThrow(/b\.md/);
    expect(r.files.get('/vault/b.md')).toBe('b\n');
    expect(r.doc(id).isDirty).toBe(true);
  });

});

// ================================================================== which tab takes focus

/** a.md, b.md and c.md open in one pane, in that order, with `focused` the pane's focused tab */
interface ThreeTabs {
  r: EditorRig;
  pane: string;
  a: string;
  b: string;
  c: string;
}

async function threeTabs(focused: 'a' | 'b' | 'c'): Promise<ThreeTabs> {
  const r: EditorRig = await editorRig({ seed: { '/vault/a.md': 'a\n', '/vault/b.md': 'b\n', '/vault/c.md': 'c\n' } });
  r.setAutoSave(false);
  const tabs: ThreeTabs = { r, pane: '', a: r.open('/vault/a.md'), b: r.open('/vault/b.md'), c: r.open('/vault/c.md') };
  tabs.pane = (r.multiplex.findNodeWithItem(tabs.a) as MultiplexNode).id;
  r.multiplex.setActiveItem(tabs.pane, tabs[focused]);
  return tabs;
}

/** the pane's focused tab, as its toolbar highlights it */
function focusedTab(t: ThreeTabs): string | null {
  return t.r.multiplex.findNode(t.pane)?.activeItemId ?? null;
}

describe('closing the focused tab focuses the tab beside it', () => {

  it('happy path: Save focuses the next tab', async () => {
    const t: ThreeTabs = await threeTabs('b');
    t.r.documents.updateMkdn(t.b, 'b edited\n');
    expect(await closeTab(t.r, t.b, scripted('save'))).toBe(true);
    expect(focusedTab(t)).toBe(t.c);
  });

  it('happy path: Save a copy focuses the next tab', async () => {
    const t: ThreeTabs = await threeTabs('b');
    t.r.documents.updateMkdn(t.b, 'b edited\n');
    expect(await closeTab(t.r, t.b, scripted('copy'), '/elsewhere/b-copy.md')).toBe(true);
    expect(focusedTab(t)).toBe(t.c);
  });

  it('happy path: Discard focuses the next tab', async () => {
    const t: ThreeTabs = await threeTabs('b');
    t.r.documents.updateMkdn(t.b, 'b edited\n');
    expect(await closeTab(t.r, t.b, scripted('discard'))).toBe(true);
    expect(focusedTab(t)).toBe(t.c);
  });

  it('happy path: a clean tab focuses the next tab', async () => {
    const t: ThreeTabs = await threeTabs('b');
    expect(await closeTab(t.r, t.b, scripted())).toBe(true);
    expect(focusedTab(t)).toBe(t.c);
  });

  it('edge case: the last tab focuses the tab before it', async () => {
    const t: ThreeTabs = await threeTabs('c');
    t.r.documents.updateMkdn(t.c, 'c edited\n');
    expect(await closeTab(t.r, t.c, scripted('save'))).toBe(true);
    expect(focusedTab(t)).toBe(t.b);
  });

  it('edge case: closing a tab that is not focused keeps the focus where it is', async () => {
    const t: ThreeTabs = await threeTabs('a');
    expect(await closeTab(t.r, t.b, scripted())).toBe(true);
    expect(focusedTab(t)).toBe(t.a);
  });

});

// ================================================================== Close View: every tab in the pane

describe('Close View on a pane with unsaved tabs, Auto save off', () => {

  async function twoEdited(): Promise<{ r: EditorRig; a: string; b: string; pane: MultiplexNode }> {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const a: string = r.open('/vault/a.md');
    const b: string = r.open('/vault/b.md');
    r.documents.updateMkdn(a, 'a edited\n');
    r.documents.updateMkdn(b, 'b edited\n');
    return { r, a, b, pane: r.main().children[0] };
  }

  /** the pane menu's Close View: the guard over the pane's tabs, then the pane closes, which releases its docs */
  async function closeView(r: EditorRig, pane: MultiplexNode, confirm: CloseGuardConfirm): Promise<boolean> {
    const itemIds: string[] = r.multiplex.findNode(pane.id)?.itemIds ?? [];
    const ok: boolean = await confirmCloseView(itemIds, closeGuardDocs(r.documents), confirm, host(r), vault(r));
    if (!ok) return false;
    r.multiplex.rmNode(pane.id);
    return true;
  }

  it('happy path: asks one question naming every unsaved tab, with Cancel, Close without saving and Save and close', async () => {
    const { r, pane } = await twoEdited();
    const confirm: ScriptedConfirm = scripted('cancel');
    await closeView(r, pane, confirm);
    expect(confirm.asked).toHaveLength(1);
    expect(confirm.asked[0].type).toBe('unsaved-close-view');
    expect(confirm.asked[0].message).toBe('"a.md" and "b.md" have unsaved edits. Save them before closing the view?');
    expect(confirm.asked[0].actions.map((a: { label: string }): string => a.label)).toEqual(['Cancel', 'Close without saving', 'Save and close']);
    expect(confirm.asked[0].actions.map((a: { value: string }): string => a.value)).toEqual(['cancel', 'discard', 'save']);
    expect(confirm.asked[0].proceed).toBe('save');
    expect(confirm.asked[0].dismiss).toBe('cancel');
  });

  it('happy path: Save and close writes every unsaved tab and the pane closes', async () => {
    const { r, pane } = await twoEdited();
    expect(await closeView(r, pane, scripted('save'))).toBe(true);
    expect(r.files.get('/vault/a.md')).toContain('a edited');
    expect(r.files.get('/vault/b.md')).toContain('b edited');
    expect(r.main().children[0].itemIds).toEqual([]);
    expect(Object.keys(get(r.documents))).toEqual([]);
  });

  it('happy path: Close without saving closes the pane and writes nothing', async () => {
    const { r, pane } = await twoEdited();
    expect(await closeView(r, pane, scripted('discard'))).toBe(true);
    expect(r.files.get('/vault/a.md')).toBe('a\n');
    expect(r.files.get('/vault/b.md')).toBe('b\n');
    expect(r.main().children[0].itemIds).toEqual([]);
    expect(Object.keys(get(r.documents))).toEqual([]);
  });

  it('happy path: Cancel keeps every tab with its edit; nothing is written', async () => {
    const { r, a, b, pane } = await twoEdited();
    expect(await closeView(r, pane, scripted('cancel'))).toBe(false);
    expect(r.doc(a).mkdn).toBe('a edited\n');
    expect(r.doc(b).mkdn).toBe('b edited\n');
    expect(r.multiplex.findNode(pane.id)?.itemIds).toEqual([a, b]);
    expect(r.files.get('/vault/a.md')).toBe('a\n');
    expect(r.files.get('/vault/b.md')).toBe('b\n');
  });

  it('happy path: Auto save on closes the pane without asking', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const a: string = r.open('/vault/a.md');
    r.documents.updateMkdn(a, 'a edited\n');
    const confirm: ScriptedConfirm = scripted();
    expect(await closeView(r, r.main().children[0], confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('happy path: Settings lists the question as its own on/off toggle under File operations', () => {
    expect(CONFIRM_TYPES['unsaved-close-view']).toBe('Close view with unsaved files');
    expect(CONFIRM_GROUPS.find((g: { title: string }): boolean => g.title === 'File operations')?.types).toContain('unsaved-close-view');
  });

  it('edge case: the toggle off saves and closes with no question', async () => {
    const { r, pane } = await twoEdited();
    const silenced: ConfirmController = createConfirm({
      isSilenced: (type: string): boolean => type === 'unsaved-close-view',
      setSilenced: (): void => {},
    });
    expect(await closeView(r, pane, silenced)).toBe(true);
    expect(get(silenced).open).toBe(false);
    expect(r.files.get('/vault/a.md')).toContain('a edited');
    expect(r.files.get('/vault/b.md')).toContain('b edited');
  });

  it('edge case: one unsaved tab beside a clean one: the question names the unsaved tab alone', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const a: string = r.open('/vault/a.md');
    r.open('/vault/b.md');
    r.documents.updateMkdn(a, 'a edited\n');
    const confirm: ScriptedConfirm = scripted('save');
    expect(await closeView(r, r.main().children[0], confirm)).toBe(true);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.message)).toEqual([
      '"a.md" has unsaved edits. Save them before closing the view?',
    ]);
  });

  it('edge case: a clean pane closes without asking', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    r.open('/vault/a.md');
    r.open('/vault/b.md');
    const confirm: ScriptedConfirm = scripted();
    expect(await closeView(r, r.main().children[0], confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a tab whose file is gone asks to save a copy first, then the one question covers the rest', async () => {
    const { r, pane } = await twoEdited();
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    const confirm: ScriptedConfirm = scripted('close', 'save');
    expect(await closeView(r, pane, confirm)).toBe(true);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['deleted-close', 'unsaved-close-view']);
    expect(confirm.asked[1].message).toBe('"b.md" has unsaved edits. Save them before closing the view?');
    expect(r.files.has('/vault/a.md')).toBe(false);
    expect(r.files.get('/vault/b.md')).toContain('b edited');
  });

  it('edge case: Cancel on a gone tab\'s question keeps the pane and asks nothing more', async () => {
    const { r, a, b, pane } = await twoEdited();
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    const confirm: ScriptedConfirm = scripted('cancel');
    expect(await closeView(r, pane, confirm)).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['deleted-close']);
    expect(r.multiplex.findNode(pane.id)?.itemIds).toEqual([a, b]);
  });

  it('edge case: a gone tab whose text is saved in a copy asks nothing; the one question covers the rest', async () => {
    const { r, a, pane } = await twoEdited();
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    await saveTab(a, closeGuardDocs(r.documents), host(r, '/vault/copy.md'), vault(r));
    const confirm: ScriptedConfirm = scripted('save');
    expect(await closeView(r, pane, confirm)).toBe(true);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['unsaved-close-view']);
    expect(confirm.asked[0].message).toBe('"b.md" has unsaved edits. Save them before closing the view?');
    expect(r.files.get('/vault/copy.md')).toBe('a edited\n');
    expect(r.files.get('/vault/b.md')).toContain('b edited');
  });

  it('error: Save and close with a write that fails tells the user and keeps the pane; the other tab is saved', async () => {
    const { r, a, b, pane } = await twoEdited();
    const write: (path: string, content: string) => Promise<void> = r.fs.writeTextFile;
    r.fs.writeTextFile = async (path: string, content: string): Promise<void> => {
      if (content.includes('a edited')) throw new Error('ENOSPC: no space left on device');
      return write(path, content);
    };
    expect(await closeView(r, pane, scripted('save'))).toBe(false);
    expect(r.told).toEqual(['Could not save "a.md"']);
    expect(r.doc(a).isDirty).toBe(true);
    expect(r.doc(b).isDirty).toBe(false);
    expect(r.files.get('/vault/b.md')).toContain('b edited');
    expect(r.multiplex.findNode(pane.id)?.itemIds).toEqual([a, b]);
  });

});

// ================================================================== a vault switch: every open doc

describe('switching vaults with unsaved edits, Auto save off', () => {

  it('happy path: asks for each unsaved note before the switch; Cancel keeps the vault and the edits', async () => {
    const { r, id } = await edited(false);
    const confirm: ScriptedConfirm = scripted('cancel');
    const open: string[] = Object.keys(get(r.documents));
    expect(await confirmCloseTabs(open, closeGuardDocs(r.documents), confirm, host(r), vault(r))).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['unsaved-close']);
    expect(r.doc(id).mkdn).toBe('a edited\n');
    expect(r.files.get('/vault/a.md')).toBe('a\n');
  });

});

// ================================================================== a restart: a closed tab stays closed

describe('a tab closed before quitting stays closed: the next launch\'s vault switch asks nothing about it', () => {

  /** the session as +page.svelte wires it, over the rig's documents store and layout */
  function session(r: EditorRig): Session {
    return createSession({
      getConfigPath: (): string => CONFIG,
      multiplex: r.multiplex,
      settings: r.settings,
      documents: r.documents,
      loadSettings: async (): Promise<void> => {},
      restoreSubsystems: (): void => {},
      hydrateDocuments: (cp: string | undefined): Promise<void> => r.documents.hydrate(cp as string),
      loadWorkspace: (): Promise<void> => r.layout.load(),
      loadActive: (): void => {},
      applyTheme: (): void => {},
      indexVault: (): void => {},
      saveSettings: async (): Promise<void> => {},
      persistDocuments: (cp: string): Promise<void> => r.documents.persist(cp),
      saveWorkspace: (): Promise<void> => r.layout.save(),
      saveActive: (): void => {},
      onError: (phase: 'load' | 'save', error: unknown): void => { throw new Error(`session ${phase}: ${twine.errMsg(error)}`); },
    });
  }

  /** the next launch: fresh stores over the same disk, Auto save off as its settings restore it */
  async function relaunch(r: EditorRig): Promise<EditorRig> {
    const next: EditorRig = await editorRig({ over: r });
    next.setAutoSave(false);
    await session(next).load();
    return next;
  }

  /** the window close saves, then the next launch */
  async function restart(r: EditorRig): Promise<EditorRig> {
    await session(r).save();
    return relaunch(r);
  }

  /** the vault switch's guard over every doc the app holds, as VaultSwitcher runs it */
  async function switchVault(r: EditorRig, confirm: CloseGuardConfirm): Promise<boolean> {
    return confirmCloseTabs(Object.keys(get(r.documents)), closeGuardDocs(r.documents), confirm, host(r), vault(r));
  }

  // happy path

  it('happy path: a deleted note with unsaved edits, its tab closed with Close', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    expect(await closeTab(r, id, scripted('close'))).toBe(true);
    const next: EditorRig = await restart(r);
    const confirm: ScriptedConfirm = scripted();
    expect(await switchVault(next, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('happy path: a note closed clean, then deleted while the app was closed', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.open('/vault/a.md');
    expect(await closeTab(r, id, scripted())).toBe(true);
    await session(r).save();
    r.files.delete('/vault/a.md');
    const next: EditorRig = await relaunch(r);
    const confirm: ScriptedConfirm = scripted();
    expect(await switchVault(next, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  // edge case

  it('edge case: a deleted note with no edits, its tab closed with Close', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.open('/vault/a.md');
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    expect(await closeTab(r, id, scripted('close'))).toBe(true);
    const next: EditorRig = await restart(r);
    const confirm: ScriptedConfirm = scripted();
    expect(await switchVault(next, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a deleted note with unsaved edits, its tab closed with Save As: the copy holds the edits', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    expect(await closeTab(r, id, scripted('save'), '/elsewhere/a-copy.md')).toBe(true);
    expect(r.files.get('/elsewhere/a-copy.md')).toBe('a edited\n');
    const next: EditorRig = await restart(r);
    const confirm: ScriptedConfirm = scripted();
    expect(await switchVault(next, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a deleted note with unsaved edits, its pane closed by Close View answered Close', async () => {
    const { r, id } = await edited(false);
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    const pane: MultiplexNode = r.multiplex.findNodeWithItem(id) as MultiplexNode;
    expect(await confirmCloseView([id], closeGuardDocs(r.documents), scripted('close'), host(r), vault(r))).toBe(true);
    r.multiplex.rmNode(pane.id);
    const next: EditorRig = await restart(r);
    const confirm: ScriptedConfirm = scripted();
    expect(await switchVault(next, confirm)).toBe(true);
    expect(confirm.asked).toEqual([]);
  });

  it('edge case: a tab still open across the restart keeps its doc, and a deleted one still asks', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.open('/vault/a.md');
    r.files.delete('/vault/a.md');
    r.documents.markDeletedByPath('/vault/a.md');
    const next: EditorRig = await restart(r);
    expect(next.multiplex.findNodeWithItem(id)).not.toBeNull();
    const confirm: ScriptedConfirm = scripted('cancel');
    expect(await switchVault(next, confirm)).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['deleted-close']);
  });

  // warning

  it('warning: unsaved edits no tab shows still ask at the vault switch, so they are never dropped unasked', async () => {
    const { r, id } = await edited(false);
    const pane: MultiplexNode = r.multiplex.findNodeWithItem(id) as MultiplexNode;
    r.multiplex.rmItem(pane.id, id);
    const next: EditorRig = await restart(r);
    const confirm: ScriptedConfirm = scripted('cancel');
    expect(await switchVault(next, confirm)).toBe(false);
    expect(confirm.asked.map((q: ConfirmRequest): string => q.type)).toEqual(['unsaved-close']);
    expect(get(next.documents)[id].mkdn).toBe('a edited\n');
  });

});
