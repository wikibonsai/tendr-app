import { v4 as uuidv4 } from 'uuid';
import { writable, get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';

import type { FileStat, PlatformAdapter } from '$lib/system/types';
import { log } from '$lib/system/logger';

const dlog = log.scope('documents');

/** the Auto save setting as every reader takes it: on unless set off */
export function autoSaveOn(settings: { autoSave?: boolean }): boolean {
  return settings.autoSave !== false;
}

/** a clean deleted doc that does not follow a landed file: a doc already open on that file keeps its tab */
export interface ShadowedDoc {
  /** the doc that does not follow; the caller closes its tab */
  id: string;
  /** the doc already open on the file it would have followed to */
  landedId: string;
}

/**
 * `fail` tells the user a save or a reload from disk failed (the toast store's fail). `autoSave`
 * reads the Auto save setting at each call; unwired, it reads as unset, which is on
 */
export function createDocumentsStore(
  platform: PlatformAdapter,
  fail: (title: string, error: unknown) => void,
  autoSave: () => boolean = (): boolean => autoSaveOn({}),
) {

  // store stuff
  const store = writable<Record<string, MkdnDoc>>({});
  const { subscribe, set, update } = store;

  // vault-file writes route through the injected FileOps.write so the write is
  // MARKED (the file watcher skips it → no external-change race), the index
  // updates, and the `: mtime ::` auto-stamp folds into the single write. write()
  // resolves with the content it actually wrote (stamp included) so saveFile can
  // sync the buffer to disk. Late-bound because FileOps is created after this store.
  type FileWrite = (path: string, content: string, opts?: { base?: string }) => Promise<string>;
  let fileWrite: FileWrite | null = null;
  function setFileWrite(fn: FileWrite): void {
    fileWrite = fn;
  }

  // open files read through synth's read command. Late-bound like fileWrite: synth is built
  // from this store. Read before any per-doc catch, which would hide an unwired store.
  type FileRead = (uri: string) => Promise<{ content: string }>;
  let fileRead: FileRead | null = null;
  function setFileRead(fn: FileRead): void {
    fileRead = fn;
  }
  // the session snapshot (.tendr/documents.json) lands through synth's raw write, which
  // writes a temp file and renames it over, so a failed write leaves the last good file.
  // Late-bound like fileWrite
  type StateWrite = (files: { path: string; content: string }[]) => Promise<void>;
  let stateWrite: StateWrite | null = null;
  function setStateWrite(fn: StateWrite): void {
    stateWrite = fn;
  }
  function wiredRead(): FileRead {
    if (!fileRead) throw new Error('documents: disk read not wired (call setFileRead)');
    return fileRead;
  }

  // checks

  function isEmpty(): boolean {
    let empty = true;
    update(state => { empty = Object.keys(state).length === 0; return state; });
    return empty;
  }

  // json

  // true when `path` is no longer on disk. A failed check counts as present, so the read
  // error that prompted it is still reported.
  async function goneFromDisk(path: string): Promise<boolean> {
    return platform.fs.exists(path).then((there: boolean): boolean => !there, (): boolean => false);
  }

  async function hydrate(configPath: string): Promise<void> {
    const read: FileRead = wiredRead();
    const documentsFilePath = await platform.path.join(configPath, 'documents.json');
    try {
      const fileContent: string = await platform.fs.readTextFile(documentsFilePath);
      const documentsState = JSON.parse(fileContent);
      // a conflicted doc waits on the conflict banner, which doesn't survive a restart; the next save raises it again
      for (const doc of Object.values(documentsState) as MkdnDoc[]) {
        delete doc.isConflicted;
        // a buffer holding the disk text it is based on has nothing to save: it reloads as a clean doc does
        if (doc.isDirty && (doc.base !== undefined) && (doc.mkdn === doc.base)) doc.isDirty = false;
        // a doc marked copied keeps the mark while it still holds the copied text, its base
        if ((doc.isCopied === true) && (doc.mkdn !== doc.base)) delete doc.isCopied;
      }

      // preserve live DIRTY docs over the persisted snapshot: this load re-runs on
      // every mount of the main route (e.g. returning from zen mode, where the save
      // hotkey was unmounted) — replacing the store wholesale discarded any unsaved
      // edits made while the multiplex page was away.
      const dirtyIds: Set<string> = new Set(
        Object.entries(get(store))
          .filter(([, d]) => (d as MkdnDoc).isDirty)
          .map(([id]) => id));
      update(state => {
        const merged: Record<string, MkdnDoc> = { ...documentsState };
        for (const id of dirtyIds) {
          if (state[id]) merged[id] = state[id];
        }
        return merged;
      });

      // re-read any open documents whose content may have changed on disk
      for (const [id, doc] of Object.entries(documentsState) as [string, MkdnDoc][]) {
        if (!doc.path) continue;
        if (dirtyIds.has(id)) continue; // never overwrite unsaved live edits with disk
        // nor the unsaved buffer a failed save or a conflict left behind: its next save checks the disk
        if (doc.isDirty) continue;
        // media opens in the file viewer: there is no text buffer to reload
        if (twine.getMediaType(doc.path) !== 'unknown') continue;
        try {
          const { content } = await read(doc.path);
          if (content !== doc.mkdn) {
            const stat = await platform.fs.stat(doc.path);
            reloadFromDisk(id, content, stat.mtime, doc.path);
          } else {
            rebase(id, content);
          }
        } catch (error) {
          // a file gone from disk keeps its snapshot buffer: its delete is handled elsewhere
          if (await goneFromDisk(doc.path)) continue;
          fail(`Could not reload ${doc.filename}`, error);
        }
      }

      // a restored unsaved edit saves as an edit does: on the autosave tick, under Auto save
      for (const [id, doc] of Object.entries(documentsState) as [string, MkdnDoc][]) {
        if (doc.isDirty && !dirtyIds.has(id)) scheduleSave(id);
      }
    } catch (error) {
      // No documents.json for this vault (new/never-opened vault) or it's
      // unreadable → start clean. Without this reset the previous vault's open
      // tabs leak into the new vault (the read throws, the store keeps its old
      // state). See also the multiplex layout reset in workspace.ts load().
      set({});
      dlog.warn('no documents store loaded (reset to empty):', error);
    }
  }

  async function persist(configPath: string): Promise<void> {
    if (!stateWrite) throw new Error('documents: state write not wired (call setStateWrite)');
    const write: StateWrite = stateWrite;
    const documentsFilePath: string = await platform.path.join(configPath, 'documents.json');
    // snapshot the store synchronously...
    const fileContent: string = JSON.stringify(get(store), null, 2);
    // ...then await the write outside any store callback, so a write failure rejects
    // to the caller instead of detaching as a floating promise.
    await write([{ path: documentsFilePath, content: fileContent }]);
  }

  // files

  // one write per doc at a time: each save's base is what the last one wrote
  const saving: Map<string, Promise<string | undefined>> = new Map();
  // the last write failure per doc; a clean write clears it. An entry marks a failure
  // episode: the user hears about its first failure, not each autosave retry.
  const saveErrors: Map<string, unknown> = new Map();

  // a swap: the user navigates an item (a tab) to another file. Counted per item, so a save
  // still running when its item swaps can tell, and leave the new file's doc alone. A rename
  // or an edit is not a swap: the item keeps its doc.
  const swaps: Map<string, number> = new Map();

  /**
   * write the doc's buffer to disk through FileOps. Resolves with the text the disk holds after
   * the save, the `: mtime ::` stamp included, also when the index or an open doc could not
   * follow the write; undefined when no text reached disk: no doc or path, a refused save (the
   * disk moved off the buffer), a failed write. A caller holding other buffers on the file
   * bases them on the resolved text
   */
  async function saveFile(id: string): Promise<string | undefined> {
    const write = (): Promise<string | undefined> => writeDoc(id);
    const inFlight: Promise<string | undefined> | undefined = saving.get(id);
    // with nothing in flight it starts now: the buffer is captured at the call, not a tick later
    const run: Promise<string | undefined> = inFlight ? inFlight.then(write, write) : write();
    saving.set(id, run);
    try {
      return await run;
    } finally {
      if (saving.get(id) === run) saving.delete(id);
    }
  }

  async function writeDoc(id: string): Promise<string | undefined> {
    const doc: MkdnDoc | undefined = get(store)[id];
    if (!doc || !doc.path) return undefined;
    // vault writes go ONLY through FileOps (it marks the write so the watcher
    // skips it + runs the index pipeline). No raw-fs fallback: fail loudly if it
    // isn't wired (setFileWrite is called at composition — +layout.svelte).
    if (!fileWrite) throw new Error('documents.saveFile: FileOps not wired (call setFileWrite)');
    const write = fileWrite;
    const swap: number | undefined = swaps.get(id);
    try {
      // FileOps.write auto-stamps `: mtime ::` (gate + declared-only + change-only live
      // there) and resolves with the content it actually wrote, stamp included.
      const written: string = await write(doc.path, doc.mkdn, doc.base === undefined ? undefined : { base: doc.base });
      saveErrors.delete(id);
      update(state => {
        const cur: MkdnDoc | undefined = state[id];
        if (!cur || swaps.get(id) !== swap) return state;
        // the write is awaited and can be SLOW (FileOps runs the whole index-file
        // pipeline synchronously) — if the user typed during it, rolling the buffer
        // back to the written snapshot would delete their keystrokes out of the live
        // editor (the 2026-08-29 doubled/vanishing-chars corruption). Keep the newer
        // content + dirty flag; the next debounced save reconciles buffer and disk.
        if (cur.mkdn !== doc.mkdn) {
          return { ...state, [id]: { ...cur, base: written, lastSaved: Date.now() } };
        }
        // quiet save: install what write() wrote so buffer == disk, mtime line included
        // (no phantom-dirty, no external-change conflict on the watcher echo).
        return { ...state, [id]: { ...cur, mkdn: written, base: written, isDirty: false, lastSaved: Date.now() } };
      });
      return written;
    } catch (error) {
      // the disk moved off this buffer: FileOps raised the conflict banner, and the doc is
      // conflicted (no save lands) until the user picks a side
      if (error instanceof synthesis.FileChangedError) {
        update((state) => (state[id] && swaps.get(id) === swap ? { ...state, [id]: { ...state[id], isConflicted: true } } : state));
        return undefined;
      }
      // the text is on disk though the index or an open doc could not follow: the next save
      // starts from it, or it would read its own text as an outside change
      let onDisk: string | undefined;
      if (error instanceof synthesis.OutOfSyncError) {
        update((state) => (state[id] && swaps.get(id) === swap ? { ...state, [id]: { ...state[id], base: error.written } } : state));
        onDisk = error.written;
      }
      const known: boolean = saveErrors.has(id);
      saveErrors.set(id, error);
      dlog.error(`failed to save ${doc.path}:`, error);
      if (!known) fail(`Could not save "${doc.filename}"`, error);
      return onDisk;
    }
  }

  // The gated save: write an open doc to disk IF it has unsaved changes. No-op when the
  // item is unknown, pathless, deleted, conflicted, or already clean. Delegates the actual
  // write to saveFile (→ FileOps), and rejects when that cannot start, so flush and flushAll
  // callers (unmount, app close) can tell the user or refuse.
  async function saveIfDirty(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const doc: MkdnDoc | undefined = get(store)[id];
    if (!doc?.path || !doc.isDirty || doc.isDeleted || doc.isConflicted) return;
    await saveFile(id);
  }

  // The user-facing save that every save trigger shares: Cmd+S in multiplex and zen, the
  // view menu's Save, the unsaved indicator, and the autosave timer. Gated, so a Cmd+S on a
  // saved file is safe. Never rejects, so a trigger can fire it without awaiting: writeDoc
  // tells the user about a failed write, and a save that cannot start reaches them here.
  async function save(id: string | null | undefined): Promise<void> {
    try {
      await saveIfDirty(id);
    } catch (error) {
      const doc: MkdnDoc | undefined = id ? get(store)[id] : undefined;
      fail(`Could not save "${doc?.filename ?? id}"`, error);
    }
  }

  // autosave contract

  // The debounced write-to-disk POLICY lives here (not in the editor component) so
  // every editor surface (multiplex, zen) shares one timing + one gate. The flush
  // TRIGGERS stay distributed — each caller owns its moment: the editor calls
  // scheduleSave on keystroke + flush on unmount/tab-switch; +layout calls flushAll
  // on app-close; Cmd+S / nav call save() / saveFile() directly. Per-id timers,
  // since the multiplex can have several editor panes open at once.
  const AUTOSAVE_DELAY_MS: number = 2000;
  const saveTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();

  // the Auto save setting (Settings.autoSave), read at each call: off, no write below lands a
  // buffer on the user's behalf, and an edit stays in its tab until save() or saveFile(), the explicit writes
  function isAutoSave(): boolean {
    return autoSave();
  }

  /** debounced autosave: (re)arm a ~2s timer for this doc. The fire is gated by save() and the setting */
  function scheduleSave(id: string): void {
    if (!autoSave()) return;
    const existing = saveTimers.get(id);
    if (existing) clearTimeout(existing);
    saveTimers.set(id, setTimeout(() => { saveTimers.delete(id); if (autoSave()) void save(id); }, AUTOSAVE_DELAY_MS));
  }

  /**
   * force this doc's pending save now (cancels its timer). Gated: a clean / deleted /
   * pathless doc no-ops — so it's safe on unmount / tab-switch even with no timer
   */
  function flush(id: string): Promise<void> {
    const t = saveTimers.get(id);
    if (t) { clearTimeout(t); saveTimers.delete(id); }
    return autoSave() ? saveIfDirty(id) : Promise.resolve();
  }

  /** force every dirty doc to disk (app quit). Clears all pending timers first */
  function flushAll(): Promise<void> {
    for (const t of saveTimers.values()) clearTimeout(t);
    saveTimers.clear();
    if (!autoSave()) return Promise.resolve();
    return Promise.all(Object.keys(get(store)).map((id) => saveIfDirty(id))).then(() => {});
  }

  /**
   * flushAll for a write plan: rejects when a buffer stayed off disk, so no plan runs over it.
   * Only docs save would write count: a conflicted doc is waiting on the user's conflict choice,
   * and with Auto save off every buffer waits on the user's save
   */
  async function flushForPlan(): Promise<void> {
    await flushAll();
    if (!autoSave()) return;
    const docs: Record<string, MkdnDoc> = get(store);
    for (const [id, error] of saveErrors) {
      const doc: MkdnDoc | undefined = docs[id];
      if (doc?.path && doc.isDirty && !doc.isDeleted && !doc.isConflicted) {
        throw new Error(`could not save ${doc.path}: ${twine.errMsg(error)}`);
      }
    }
  }

  ////
  // CRUD

  function newDocument(id: string | null = null): string {
    const newId: string = (id === null) ? uuidv4() : id;

    update(docs => {
      return {
        ...docs,
        [newId]: {
          filename: 'Untitled.md',
          mkdn: '',
          path: '',
          isDirty: false,
          lastModified: Date.now(),
          lastSaved: Date.now(),
        },
      };
    });

    return newId;
  }

  // filename

  function updateFname(docId: string, filename: string): void {
    update((docs) => {
      return {
        ...docs,
        [docId]: {
          ...docs[docId],
          filename: filename || docs[docId]?.filename,
        },
      };
    });
  }

  // markdown content

  function openMkdn(node: MkdnDoc): string {
    const newId: string = uuidv4();

    update(docs => {
      return {
        ...docs,
        [newId]: withBase(node),
      };
    });

    return newId;
  }

  // a clean doc arriving from disk is based on what it holds
  function withBase(doc: MkdnDoc): MkdnDoc {
    return (doc.base === undefined && !doc.isDirty) ? { ...doc, base: doc.mkdn } : doc;
  }

  function updateMkdn(docId: string, mkdn: string): void {
    update((docs) => {
      // an edit that returns the buffer to the disk text it is based on leaves nothing to save
      const base: string | undefined = docs[docId]?.base;
      const edited: MkdnDoc = {
        ...docs[docId],
        mkdn,
        isDirty: (base === undefined) || (mkdn !== base),
        lastModified: Date.now(),
      };
      // a copy holds the text it was saved from: text typed since is not in it, and the mark goes
      if (mkdn !== docs[docId]?.mkdn) delete edited.isCopied;
      return { ...docs, [docId]: edited };
    });
  }

  /**
   * drop a doc's unsaved edits: the buffer returns to the disk bytes it is based on, clean,
   * so no save or flush writes it and a closed tab's doc can be pruned. A buffer never based
   * on disk (a scratch tab) is removed
   */
  function discard(docId: string): void {
    update((docs) => {
      const doc: MkdnDoc | undefined = docs[docId];
      if (!doc) return docs;
      if (doc.base === undefined) {
        const next: Record<string, MkdnDoc> = { ...docs };
        delete next[docId];
        return next;
      }
      return { ...docs, [docId]: { ...doc, mkdn: doc.base, isDirty: false, isConflicted: false } };
    });
  }

  /** replace the document at an item ID (used by in-tab navigation) */
  function replaceDocument(docId: string, doc: MkdnDoc): void {
    if (get(store)[docId]?.path !== doc.path) swaps.set(docId, (swaps.get(docId) ?? 0) + 1);
    update((docs) => ({
      ...docs,
      [docId]: withBase(doc),
    }));
  }

  /**
   * the buffer stays, based on these disk bytes now: keeping yours, or a stamp the buffer outran
   */
  function rebase(docId: string, disk: string): void {
    update((docs) => (docs[docId] ? { ...docs, [docId]: { ...docs[docId], base: disk, isConflicted: false } } : docs));
  }

  /**
   * the buffer's text at `copy` landed in a copy (Save a copy on a doc whose file is gone): the
   * doc is based on it, clean while the buffer still holds it, dirty once typed in since. While
   * the buffer holds the copied text the doc is marked copied, and the close guard asks nothing
   * of it: its text is saved. A copy that landed at `landedAt`, a note inside the vault, is the
   * doc's file from here on: the doc moves there, its tab showing the copy's name, no longer
   * flagged deleted and never marked copied
   */
  function copySaved(docId: string, copy: string, landedAt?: string): void {
    update((docs) => {
      const doc: MkdnDoc | undefined = docs[docId];
      if (!doc) return docs;
      const copied: MkdnDoc = { ...doc, base: copy, isDirty: doc.mkdn !== copy };
      if (landedAt !== undefined) {
        delete copied.isCopied;
        return { ...docs, [docId]: { ...copied, path: landedAt, filename: twine.basename(landedAt), isDeleted: false } };
      }
      // text typed while the picker was open is not in the copy: the mark is not set
      if (doc.mkdn === copy) copied.isCopied = true;
      else delete copied.isCopied;
      return { ...docs, [docId]: copied };
    });
  }

  /**
   * update content from an external disk read (not dirty — content matches disk).
   *
   * `expectedPath` guards against a nav race: callers read a file async then sync the
   * open doc, but the tab may have been navigated to a DIFFERENT file in the gap (e.g.
   * a knowtree write racing an in-tab nav). Stamping the old file's content onto the
   * now-different doc corrupts it (content of A under path of B → the next save writes
   * A's text to B). When provided, only sync if the doc is STILL that file
   */
  function syncFromDisk(docId: string, content: string, mtime: number, expectedPath?: string): void {
    update((docs) => {
      const existing = docs[docId];
      if (!existing) return docs;
      if (expectedPath !== undefined && existing.path !== expectedPath) return docs;
      const synced: MkdnDoc = {
        ...existing,
        mkdn: content,
        base: content,
        isConflicted: false,
        isDirty: false,
        lastModified: mtime,
        lastSaved: mtime,
      };
      // the buffer holds the disk text now, not a copy's
      delete synced.isCopied;
      return { ...docs, [docId]: synced };
    });
  }

  /**
   * a reload from disk lands on a clean buffer only. Text typed while the read was in flight
   * stays dirty, based on the text it started from, so its next save meets the moved disk as a
   * conflict instead of writing over it. Returns whether the reload landed
   */
  function reloadFromDisk(docId: string, content: string, mtime: number, path: string): boolean {
    if (get(store)[docId]?.isDirty) return false;
    syncFromDisk(docId, content, mtime, path);
    return true;
  }

  /**
   * re-read every open, non-dirty doc whose on-disk content diverged (an external edit),
   * folding the change back into its buffer. Returns how many changed. This is the
   * disk-vs-buffer reconciliation the store owns — the buffer twin of fileOps.syncExternal;
   * a host calls it on window-focus. Dirty docs are skipped (local edits win), text typed
   * while a read is in flight included; a disappeared file is left as-is (its delete is
   * handled elsewhere)
   */
  async function syncExternal(): Promise<number> {
    const read: FileRead = wiredRead();
    let changed: number = 0;
    for (const [id, doc] of Object.entries(get(store)) as [string, MkdnDoc][]) {
      if (!doc.path || doc.isDirty) continue;
      // media opens in the file viewer: there is no text buffer to reload
      if (twine.getMediaType(doc.path) !== 'unknown') continue;
      try {
        const { content } = await read(doc.path);
        if (content !== doc.mkdn) {
          const stat = await platform.fs.stat(doc.path);
          if (reloadFromDisk(id, content, stat.mtime, doc.path)) changed++;
        }
      } catch (error) {
        // a file gone from disk keeps its buffer: its delete is handled elsewhere
        if (await goneFromDisk(doc.path)) continue;
        fail(`Could not reload ${doc.filename}`, error);
      }
    }
    return changed;
  }

  /**
   * drop docs that no open tab (or the reopen buffer) references anymore.
   *
   * Closing a tab (multiplex.rmItem) removes it from the pane tree but leaves its MkdnDoc
   * here (a closed tab's doc has a path but no pane), so without a prune the store grows
   * with stale docs that also confuse wikilink de-dup. This reconciles the store against
   * `keep`, the itemIds still referenced (live panes ∪ reopen buffer).
   *
   * Dirty docs are retained even if unreferenced, so a stray orphan can never
   * silently discard unsaved edits (the close flow saves before closing anyway)
   *
   * @returns the ids actually pruned
   */
  function pruneExcept(keep: Set<string>): string[] {
    const pruned: string[] = [];
    update((docs) => {
      const next = { ...docs };
      for (const [id, d] of Object.entries(docs)) {
        if (keep.has(id)) continue;
        if ((d as MkdnDoc).isDirty) continue; // never drop unsaved work
        delete next[id];
        pruned.push(id);
      }
      return pruned.length ? next : docs; // no-op keeps the same reference
    });
    return pruned;
  }

  /** every doc open at `oldPath` follows its file to `newPath`; its tab shows the new basename, as an opened file's does */
  function renameDocument(oldPath: string, newPath: string): void {
    const filename: string = twine.basename(newPath);
    dlog.debug(
      'renaming document: \n'
    + `      Old path: ${oldPath}\n`
    + `      New path: ${newPath}\n`
    + `      New filename: ${filename}`,
    );

    // Find all documents with the old path
    update(store => {
      let documentsUpdated = 0;
      const updatedStore = { ...store }; // Create a new object to ensure reactivity

      // Loop through the store and update any document with the matching path
      for (const [id, doc] of Object.entries(updatedStore)) {
        if (doc.path === oldPath) {
          dlog.debug(
            `updating document ${id}:\n`
          + `            Old: ${doc.filename} at ${doc.path}\n`
          + `            New: ${filename} at ${newPath}`,
          );

          // Update with a new object to ensure reactivity
          updatedStore[id] = {
            ...doc,
            path: newPath,
            filename,
          };
          documentsUpdated++;
        }
      }

      dlog.debug(`updated ${documentsUpdated} documents`);

      return updatedStore; // Return the new object
    });
  }

  // Mark document as deleted (file removed from disk but content preserved in editor)
  // a folder path marks every document under it
  function markDeletedByPath(path: string) {
    update(store => {
      const updatedStore = { ...store };
      for (const [id, doc] of Object.entries(store)) {
        if ((doc.path === path) || twine.isWithinDir(doc.path, path)) {
          updatedStore[id] = { ...doc, isDeleted: true };
        }
      }
      return updatedStore;
    });
  }

  /**
   * a file or folder landed in place of the deleted one at `oldPath` (a taken name's Overwrite):
   * each clean doc flagged deleted at or under it opens the file at the same place under
   * `newPath`, as opening it would. A doc whose file there is missing stays flagged deleted, and
   * so does a doc with unsaved edits, text typed while the read is in flight included. Media
   * opens in the file viewer: there is no text buffer to load. Returns the docs whose file there
   * already has a doc of its own: they do not follow, and the caller closes their tabs
   */
  async function followReplaced(oldPath: string, newPath: string): Promise<ShadowedDoc[]> {
    // where a clean deleted doc's file sits under `newPath`; null when the doc does not follow
    const landedAt = (doc: MkdnDoc | undefined): string | null => {
      if (!doc || (doc.isDeleted !== true) || doc.isDirty) return null;
      if (doc.path === oldPath) return newPath;
      return twine.isWithinDir(doc.path, oldPath) ? newPath + doc.path.slice(oldPath.length) : null;
    };
    // the id of the doc already open on `path`, its file present; null when none is
    const liveAt = (path: string): string | null => {
      for (const [id, doc] of Object.entries(get(store))) {
        if ((doc.path === path) && (doc.isDeleted !== true)) return id;
      }
      return null;
    };
    const shadowed: ShadowedDoc[] = [];
    for (const id of Object.keys(get(store))) {
      const to: string | null = landedAt(get(store)[id]);
      if (!to) continue;
      const landedId: string | null = liveAt(to);
      if (landedId) {
        shadowed.push({ id, landedId });
        continue;
      }
      if (twine.getMediaType(to) !== 'unknown') continue;
      if (await goneFromDisk(to)) continue;
      let content: string;
      let stat: FileStat;
      try {
        ({ content } = await wiredRead()(to));
        stat = await platform.fs.stat(to);
      } catch (error) {
        fail(`Could not open "${twine.basename(to)}"`, error);
        continue;
      }
      const doc: MkdnDoc | undefined = get(store)[id];
      if (!doc || (landedAt(doc) !== to)) continue;
      const landed: MkdnDoc = {
        ...doc,
        path: to,
        filename: twine.basename(to),
        mkdn: content,
        base: content,
        isDeleted: false,
        isDirty: false,
        isConflicted: false,
        lastModified: stat.mtime,
        lastSaved: stat.mtime,
      };
      // the doc left the gone file: a copy of its old text no longer stands for it
      delete landed.isCopied;
      replaceDocument(id, landed);
    }
    return shadowed;
  }

  /**
   * the paths of the open notes at or under `path` whose edits wait on an explicit save, one
   * each: what a delete there would leave in their tabs. Empty with Auto save on, which writes
   * the edits within seconds
   */
  function unsavedAt(path: string): string[] {
    if (autoSave()) return [];
    const paths: Set<string> = new Set();
    for (const doc of Object.values(get(store))) {
      if (!doc.isDirty) continue;
      if ((doc.path === path) || twine.isWithinDir(doc.path, path)) paths.add(doc.path);
    }
    return [...paths];
  }

  // Generate unique ID
  function genId(prefix: string = ''): string {
    return prefix + uuidv4();
  }

  return {
    // default
    subscribe,
    // init
    // init,
    // checks
    isEmpty,
    // json cache (documents.json)
    hydrate,
    persist,
    // files
    save,
    saveFile,
    isAutoSave,
    scheduleSave,
    flush,
    flushAll,
    flushForPlan,
    setFileWrite,
    setFileRead,
    setStateWrite,
    // CRUD
    // create
    newDocument,
    // read
    openMkdn,
    // update
    updateFname,
    updateMkdn,
    discard,
    replaceDocument,
    pruneExcept,
    syncFromDisk,
    rebase,
    copySaved,
    syncExternal,
    renameDocument,
    markDeletedByPath,
    followReplaced,
    unsavedAt,
    genId,
  };
}

// Instance created by store/index.ts — do not instantiate here
