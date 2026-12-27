/**
 * the conflict banner: an open doc with unsaved edits whose file changed on disk. The
 * coordinator raises the conflict (watcher event, or a save whose base the disk moved off),
 * and the user settles it with one of two choices:
 *   - "Reload from disk": the buffer takes the disk bytes, the unsaved edits are dropped.
 *   - "Keep yours": the buffer lands over the disk bytes.
 * A choice that fails leaves the banner up and tells the user, so both versions stay put
 * and the choice can be made again
 */
import { get } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';

import type { FileConflict } from '$lib/gui/state';

/** add the banner for this tab, once: the watcher and a refused save both report the same conflict */
export function raiseConflict(conflicts: Writable<FileConflict[]>, path: string, itemId: string): void {
  conflicts.update((list: FileConflict[]): FileConflict[] =>
                     (list.some((c: FileConflict): boolean => c.itemId === itemId) ? list : [...list, { path, itemId }])
                   );
}

/** the documents store surface the banner's choices drive */
export interface ConflictDocuments extends Readable<Record<string, MkdnDoc>> {
  syncFromDisk(id: string, content: string, mtime: number, expectedPath?: string): void;
  rebase(id: string, disk: string): void;
  /** the explicit save, landing with Auto save off too; a failed write is reported by the store and leaves the doc dirty */
  save(id: string): Promise<void>;
}

export interface ConflictDeps {
  documents: ConflictDocuments;
  /** the disk read (synth.cmd.read) */
  read(path: string): Promise<{ content: string }>;
  stat(path: string): Promise<{ mtime: number }>;
  conflicts: Writable<FileConflict[]>;
  /** tell the user a choice failed (the toast store's fail) */
  fail(title: string, error: unknown): void;
}

export interface ConflictActions {
  /** the buffer takes the disk bytes */
  reloadFromDisk(id: string): Promise<void>;
  /** the buffer stays, based on what's on disk now, and lands over it */
  keepLocal(id: string): Promise<void>;
  dismissConflict(id: string): void;
}

export function createConflictActions(deps: ConflictDeps): ConflictActions {
  const { documents, read, stat, conflicts, fail } = deps;

  function dismissConflict(id: string): void {
    conflicts.update((list: FileConflict[]): FileConflict[] =>
                       list.filter((c: FileConflict): boolean => c.itemId !== id)
                     );
  }

  async function reloadFromDisk(id: string): Promise<void> {
    const doc: MkdnDoc | undefined = get(documents)[id];
    if (!doc?.path) return;
    try {
      const { content } = await read(doc.path);
      const { mtime } = await stat(doc.path);
      documents.syncFromDisk(id, content, mtime, doc.path);
    } catch (error) {
      fail(`Could not reload "${doc.filename}" from disk`, error);
      return;
    }
    dismissConflict(id);
  }

  async function keepLocal(id: string): Promise<void> {
    const doc: MkdnDoc | undefined = get(documents)[id];
    if (!doc?.path) return;
    let disk: string;
    try {
      disk = (await read(doc.path)).content;
    } catch (error) {
      fail(`Could not keep your version of "${doc.filename}"`, error);
      return;
    }
    documents.rebase(id, disk);
    await documents.save(id);
    // a failed write leaves the buffer dirty on the disk bytes; the store already told the user
    const after: MkdnDoc | undefined = get(documents)[id];
    if (after?.isDirty && after.base === disk) return;
    dismissConflict(id);
  }

  return { reloadFromDisk, keepLocal, dismissConflict };
}
