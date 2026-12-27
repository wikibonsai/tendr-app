/**
 * the close guards: what a tab with unsaved edits, or whose file is gone, asks before it
 * closes. The tab's ✕ button (ViewToolBarMain.rmTab), the ⌘W hotkey (routes/+page
 * global.closeTab) and the vault switch (VaultSwitcher) run confirmCloseTabs; the pane
 * menu's Close View (ViewMenu) runs confirmCloseView. The ⌘S hotkey (routes/+page global.save,
 * routes/zen) runs saveTab: on a tab flagged deleted it saves the same copy without closing.
 *
 * A tab whose file was deleted (or vanished from disk) offers to save a copy of the in-memory
 * content first: the file's gone, but the doc still holds it. A tab flagged deleted whose text
 * is already saved in a copy (saveTab) closes without asking; a clean one with no copy still
 * asks, since it may hold the only copy of a file deleted for good. With Auto save off, a tab with
 * unsaved edits on a live file asks Save, Discard, Save a copy or Cancel, and Close View asks
 * one question for all of its unsaved tabs; with it on, the edit saves on close (the editor's
 * unmount flush) and nothing asks
 */
import { twine } from '@wikibonsai/synth-core';
import { get } from 'svelte/store';
import type { DocumentsStore } from '$lib/gui/context';
import { namesList } from '$lib/gui/interact/confirm';
import type { ConfirmRequest } from '$lib/gui/interact/confirm';
import { log } from '$lib/system/logger';

const clog = log.scope('close');

export interface CloseGuardDoc {
  filename?: string;
  path?: string;
  isDeleted?: boolean;
  isDirty?: boolean;
  /** the text is saved in a copy (documents.copySaved): a gone file asks nothing */
  isCopied?: boolean;
  mkdn?: string;
}

export interface CloseGuardPlatform {
  fs: {
    exists: (path: string) => Promise<boolean>;
    writeTextFile: (path: string, content: string) => Promise<void>;
  };
  dialog: {
    /** the native Save-As file picker — inherently OS-level; only the yes/no PROMPT is in-app */
    save: (opts?: any) => Promise<string | null>;
  };
}

/** where a copy lands: a path inside the open vault is a new note, created through file ops */
export interface CloseGuardVault {
  /** the open vault's root; '' when none is open */
  root: string;
  /** file ops' create: indexes the note, and refuses a path that already holds a file */
  create: (uri: string, opts?: { content?: string }) => Promise<void>;
}

/** the confirm surface this guard needs — a structural subset of ConfirmController */
export interface CloseGuardConfirm {
  ask: (req: ConfirmRequest) => Promise<string>;
}

/** the documents store as the guards read and write it */
export interface CloseGuardDocs {
  /** the doc behind a tab; undefined for a tool tab */
  doc(itemId: string): CloseGuardDoc | undefined;
  /** the Auto save setting: on, a tab with unsaved edits closes without asking and its flush writes them */
  autoSave(): boolean;
  /** the explicit save; a failed write is told to the user by the store and leaves the doc dirty */
  save(itemId: string): Promise<void>;
  /** drop the doc's unsaved edits, so no later save or flush writes them */
  discard(itemId: string): void;
  /**
   * the buffer's text at `copy` landed in a copy: the doc is based on it, clean and marked copied
   * until typed in again. Landed at `landedAt`, a note inside the vault, the copy is the doc's file
   */
  copySaved(itemId: string, copy: string, landedAt?: string): void;
}

export function closeGuardDocs(documents: DocumentsStore): CloseGuardDocs {
  return {
    doc: (itemId: string): CloseGuardDoc | undefined => get(documents)[itemId],
    autoSave: documents.isAutoSave,
    save: documents.save,
    discard: documents.discard,
    copySaved: documents.copySaved,
  };
}

// a gone file: flagged deleted, or no longer on disk
async function isGone(doc: CloseGuardDoc, platform: CloseGuardPlatform): Promise<boolean> {
  if (doc.isDeleted === true) return true;
  if (!doc.path) return false;
  return !(await platform.fs.exists(doc.path).catch((e: unknown): boolean => {
    clog.warn(`exists check failed for '${doc.path}'; treating the file as gone:`, e);
    return false;
  }));
}

// where the Save-As picker opens, the filename prefilled: the doc's own folder while it still
// exists, else the vault root. A failed check on the folder is reported and opens at the root
async function pickerStart(doc: CloseGuardDoc, platform: CloseGuardPlatform, vault: CloseGuardVault): Promise<string> {
  const own: string = doc.path ? twine.dirname(doc.path) : '';
  const ownExists: boolean = (own !== '') && await platform.fs.exists(own).catch((e: unknown): boolean => {
    clog.warn(`exists check failed for '${own}'; opening the picker at the vault root:`, e);
    return false;
  });
  const folder: string = ownExists ? own : vault.root;
  const name: string = doc.filename ?? '';
  return folder ? `${folder}/${name}` : name;
}

/**
 * the Save-As picker (see pickerStart), then the copy: inside the vault a new note through file
 * ops, outside a plain write to the user's own place. Returns where the copy landed, null when
 * the picker was cancelled. Rejects when the copy cannot land, so the caller keeps the tab and
 * tells the user
 */
async function saveCopy(doc: CloseGuardDoc, platform: CloseGuardPlatform, vault: CloseGuardVault): Promise<string | null> {
  const savePath: string | null = await platform.dialog.save({ defaultPath: await pickerStart(doc, platform, vault) });
  if (!savePath) return null;
  if (twine.isWithinDir(savePath, vault.root)) {
    await vault.create(savePath, { content: doc.mkdn ?? '' });
  } else {
    await platform.fs.writeTextFile(savePath, doc.mkdn ?? '');
  }
  return savePath;
}

// the gone-file question: a copy, or close without one. A doc whose text is already saved in
// a copy (saveTab) has its answer, so it closes unasked
async function askDeletedClose(
  doc: CloseGuardDoc,
  confirm: CloseGuardConfirm,
  platform: CloseGuardPlatform,
  vault: CloseGuardVault,
): Promise<boolean> {
  if (doc.isCopied === true) return true;
  const choice: string = await confirm.ask({
    type: 'deleted-close',
    title: 'File deleted',
    message: `"${doc.filename}" no longer exists on disk. Save a copy before closing?`,
    actions: [
      { label: 'Cancel', value: 'cancel' },                    // grey, left — abort the close
      { label: 'Save As…', value: 'save', variant: 'primary' },
      { label: 'Close', value: 'close', variant: 'danger' },   // red — close without saving
    ],
    proceed: 'close', // silenced → just close (never auto-open a save picker)
    dismiss: 'cancel', // Escape / backdrop → abort (keep the tab)
  });
  if (choice === 'cancel') return false; // abort — keep the tab open
  if (choice === 'save') return (await saveCopy(doc, platform, vault)) !== null;
  return true;
}

/**
 * decide whether a tab may close, prompting (via the app's in-app confirm modal, not an OS
 * dialog) to save a copy when its file is gone. Returns `true` to proceed with the close,
 * `false` to abort (the user chose Save-As then cancelled the file picker — don't lose the tab).
 * Rejects when the copy cannot land, so the caller keeps the tab and tells the user.
 *
 * A live, on-disk file returns `true` immediately (no prompt). A dirty-but-present file is NOT
 * this guard's concern (confirmCloseTabs asks about it) — only a GONE file is
 */
export async function confirmCloseDeleted(
  doc: CloseGuardDoc | undefined,
  confirm: CloseGuardConfirm,
  platform: CloseGuardPlatform,
  vault: CloseGuardVault,
): Promise<boolean> {
  if (!doc) return true;
  if (!(await isGone(doc, platform))) return true;
  return askDeletedClose(doc, confirm, platform, vault);
}

/**
 * the explicit save of a tab (⌘S, the editor menu's Save): a doc flagged deleted has no file to
 * save into, so the Save-As picker opens and the copy lands as the close guard's Save a copy
 * does. A copy inside the vault is a note, and the tab's file from here on: the tab shows it,
 * clean, no longer flagged deleted (docs.copySaved with where it landed). A copy outside leaves
 * the tab on the gone file, flagged deleted, clean on the copied text and closing without
 * asking while it holds that text, so typing makes it dirty again and asks again. A cancelled
 * picker changes nothing.
 * Any other doc saves through the store (documents.save, which tells the user when the write
 * fails). Rejects when the copy cannot land, so the caller tells the user
 */
export async function saveTab(
  itemId: string,
  docs: CloseGuardDocs,
  platform: CloseGuardPlatform,
  vault: CloseGuardVault,
): Promise<void> {
  const doc: CloseGuardDoc | undefined = docs.doc(itemId);
  if (doc?.isDeleted === true) {
    const landed: string | null = await saveCopy(doc, platform, vault);
    if (landed === null) return;
    if (twine.isWithinDir(landed, vault.root)) docs.copySaved(itemId, doc.mkdn ?? '', landed);
    else docs.copySaved(itemId, doc.mkdn ?? '');
    return;
  }
  await docs.save(itemId);
}

// the unsaved-edits question, with Auto save off
async function askUnsavedClose(doc: CloseGuardDoc, confirm: CloseGuardConfirm): Promise<string> {
  return confirm.ask({
    type: 'unsaved-close',
    title: 'Unsaved edits',
    message: `"${doc.filename}" has unsaved edits. Save them before closing?`,
    actions: [
      { label: 'Cancel', value: 'cancel' },                       // grey, left — abort the close
      { label: 'Save a copy…', value: 'copy' },
      { label: 'Discard', value: 'discard', variant: 'danger' },  // red — close, the edits are dropped
      { label: 'Save', value: 'save', variant: 'primary' },
    ],
    proceed: 'save',   // silenced → save (never drop edits unasked)
    dismiss: 'cancel', // Escape / backdrop → abort (keep the tab)
  });
}

/**
 * decide whether a set of tabs may close, asking about each in order: a tab whose file is
 * gone asks to save a copy (confirmCloseDeleted); with Auto save off, a tab with unsaved
 * edits asks Save, Discard, Save a copy or Cancel. Cancel anywhere, a cancelled Save-As
 * picker, or a Save that did not land (the store told the user) aborts the whole close
 * with nothing discarded; discards (Discard, a landed copy, a gone tab's Close) apply only
 * once every tab has answered. Returns `true`
 * to proceed. Rejects when a copy cannot land, so the caller keeps the tabs and tells the user
 */
export async function confirmCloseTabs(
  itemIds: string[],
  docs: CloseGuardDocs,
  confirm: CloseGuardConfirm,
  platform: CloseGuardPlatform,
  vault: CloseGuardVault,
): Promise<boolean> {
  const discards: string[] = [];
  for (const itemId of itemIds) {
    const doc: CloseGuardDoc | undefined = docs.doc(itemId);
    if (!doc) continue;
    if (await isGone(doc, platform)) {
      if (!(await askDeletedClose(doc, confirm, platform, vault))) return false;
      discards.push(itemId); // Close drops the edits, or Save As put them in the copy
      continue;
    }
    if (!doc.isDirty || docs.autoSave()) continue;
    const choice: string = await askUnsavedClose(doc, confirm);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      await docs.save(itemId);
      if (docs.doc(itemId)?.isDirty) return false; // the write failed: the tab stays
      continue;
    }
    if (choice === 'copy' && ((await saveCopy(doc, platform, vault)) === null)) return false;
    discards.push(itemId); // 'discard', or 'copy' (the edits live in the copy now)
  }
  for (const itemId of discards) docs.discard(itemId);
  return true;
}

// the one unsaved-edits question for a whole view, with Auto save off
async function askUnsavedCloseView(filenames: string[], confirm: CloseGuardConfirm): Promise<string> {
  const have: string = (filenames.length === 1) ? 'has' : 'have';
  return confirm.ask({
    type: 'unsaved-close-view',
    title: 'Unsaved edits',
    message: `${namesList(filenames)} ${have} unsaved edits. Save them before closing the view?`,
    actions: [
      { label: 'Cancel', value: 'cancel' },                                   // grey, left — abort the close
      { label: 'Close without saving', value: 'discard', variant: 'danger' },  // red — close, the edits are dropped
      { label: 'Save and close', value: 'save', variant: 'primary' },
    ],
    proceed: 'save',   // silenced → save (never drop edits unasked)
    dismiss: 'cancel', // Escape / backdrop → abort (keep the view)
  });
}

/**
 * decide whether a view (a pane and all its tabs) may close: a tab whose file is gone asks to
 * save a copy (confirmCloseDeleted), then, with Auto save off, one question covers every tab
 * with unsaved edits: Save and close, Close without saving or Cancel. Cancel, a cancelled
 * Save-As picker, or a Save that did not land for any tab (the store told the user) keeps the
 * view. Returns `true` to proceed. Rejects when a copy cannot land, so the caller keeps the
 * view and tells the user
 */
export async function confirmCloseView(
  itemIds: string[],
  docs: CloseGuardDocs,
  confirm: CloseGuardConfirm,
  platform: CloseGuardPlatform,
  vault: CloseGuardVault,
): Promise<boolean> {
  const gone: string[] = [];
  const unsaved: { itemId: string; filename: string }[] = [];
  for (const itemId of itemIds) {
    const doc: CloseGuardDoc | undefined = docs.doc(itemId);
    if (!doc) continue;
    if (await isGone(doc, platform)) {
      if (!(await askDeletedClose(doc, confirm, platform, vault))) return false;
      gone.push(itemId);
      continue;
    }
    if (doc.isDirty && !docs.autoSave()) unsaved.push({ itemId, filename: doc.filename ?? itemId });
  }
  if (unsaved.length > 0) {
    const choice: string = await askUnsavedCloseView(unsaved.map((u: { filename: string }): string => u.filename), confirm);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      for (const u of unsaved) await docs.save(u.itemId);
      // a write that failed leaves its doc dirty: the view stays
      if (unsaved.some((u: { itemId: string }): boolean => docs.doc(u.itemId)?.isDirty === true)) return false;
    } else {
      for (const u of unsaved) docs.discard(u.itemId);
    }
  }
  // the gone tabs answered Close, which drops their edits, or Save As, which put them in the copy
  for (const itemId of gone) docs.discard(itemId);
  return true;
}
