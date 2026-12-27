/**
 * the app's side of a file tree rename: what `FileTree`'s `onrename` applies to the vault.
 *
 * A markdown file kept markdown renames by NAME through the rename command (disk + index +
 * open docs + the vault-wide [[wikiref]] ripple, which resolves the note by name). Everything
 * else renames by ADDRESS through the move command, which keeps the typed extension: a
 * folder, a non-markdown file, and a markdown file whose rename CHANGES its type (the rename
 * command is markdown-only and would force `.md` back). A type change is confirmed first, so
 * a fat-fingered extension never reclassifies a note silently. A taken name goes through the
 * shared conflict dialog (`gui/interact/name-conflict.ts`).
 *
 * While the index is refused (two files share a name), the ripple cannot say which copy a
 * link meant, so a markdown rename moves the file by address alone and a notice says its
 * links stayed. The move command lands it for a copy of the shared name, which is how the
 * refusal gets fixed, and refuses it for any other note; the tree shows that refusal
 */

import { twine } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';

import { resolveRenameConflict } from '$lib/gui/interact/name-conflict';
import type { ConflictConfirm, NameConflict } from '$lib/gui/interact/name-conflict';

import type { RenameDetail } from './types';
import { fileTypeChange, isMarkdownRename } from './utils';

/** what the row shows once the handler answers: true = the new name · false = its disk name ·
 *  'retry' = the input again, holding its disk name · 'refused' = its disk name and why (the
 *  abort setting skipped the dialog) */
export type RenameOutcome = boolean | 'retry' | 'refused';

export interface TreeRenameDeps {
  cmd: {
    rename(oldName: string, newName: string): Promise<unknown>;
    move(from: string, to: string): Promise<unknown>;
  };
  /** false while the index is refused: a markdown rename then moves by address */
  indexReady(): boolean;
  confirm: ConflictConfirm;
  /** open the file holding a taken name in the editor */
  openExisting(uri: string): Promise<void>;
  /** whether a folder sits at a path: a folder holding a taken name gets the folder dialog */
  isFolder(uri: string): Promise<boolean>;
  /** remove the file holding a taken name: true = gone; false = failed, the user was told */
  overwrite(conflict: NameConflict): Promise<boolean>;
  /** once an Overwrite lands: the occupant's clean tabs show the file at `landed` (createFollowReplaced) */
  replaced(occupant: string, landed: string): Promise<void>;
  /** tell the user something that is not a failure (the toast store's notify) */
  notify(title: string, detail: string): void;
}

export function createTreeRename(deps: TreeRenameDeps): (detail: RenameDetail) => Promise<RenameOutcome> {
  const { cmd, confirm } = deps;

  async function apply(detail: RenameDetail): Promise<void> {
    if (detail.type !== 'file' || !isMarkdownRename(detail.oldPath, detail.newName)) {
      await cmd.move(detail.oldPath, detail.newPath);
      return;
    }
    const oldName: string = twine.filename(detail.oldPath);
    if (deps.indexReady()) {
      await cmd.rename(oldName, twine.stripMdExt(detail.newName));
      return;
    }
    await cmd.move(detail.oldPath, detail.newPath);
    deps.notify(
      `Links to "${oldName}" were not updated`,
      `"${twine.basename(detail.oldPath)}" was renamed to "${detail.newName}", but links to it stay as they were: `
      + 'the index is refused while two files share a name.',
    );
  }

  return async (detail: RenameDetail): Promise<RenameOutcome> => {
    if (detail.type === 'file') {
      const change: { from: string; to: string } | null = fileTypeChange(detail.oldPath, detail.newName);
      if (change) {
        const choice: string = await confirm.ask({
          type: 'file-ext-change',
          title: 'Change file extension?',
          message: `This renames the file from ${change.from} to ${change.to}. Are you sure you want to change the file extension?`,
          actions: [{ label: 'Change extension', value: 'change', variant: 'primary' }, { label: 'Cancel', value: 'cancel' }],
        });
        if (choice !== 'change') return false;   // declined: nothing renamed
      }
    }
    try {
      await apply(detail);
      return true;
    } catch (e) {
      if (!(e instanceof synthesis.DuplicateFilenameError)) throw e;
      // a folder holding the name gets the folder dialog; any other occupant goes as thrown
      const conflict: NameConflict = (await deps.isFolder(e.existingUri))
                                   ? { filename: e.filename, existingUri: e.existingUri, folder: true }
                                   : e;
      return resolveRenameConflict(conflict, {
        confirm,
        openExisting: async (conflict: NameConflict): Promise<void> => {
          await deps.openExisting(conflict.existingUri);
        },
        overwrite: deps.overwrite,
        applyRename: async (): Promise<void> => {
          await apply(detail);
          await deps.replaced(conflict.existingUri, detail.newPath);
        },
      });
    }
  };
}
