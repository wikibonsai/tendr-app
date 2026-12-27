/**
 * the one dialog for a taken name, shared by every create, rename and move site. "Pick another
 * name" always means the name just typed: the existing file is only ever touched by
 * Overwrite, which deletes it as the delete setting says
 */

import { twine } from '@wikibonsai/synth-core';
import type * as synthesis from '@wikibonsai/synth-core';

/** the fields of a synth-core DuplicateFilenameError the dialog reads */
export interface NameConflict {
  filename: string;
  existingUri: string;
  /** a folder holds the name: it cannot open in the editor, and Overwrite deletes everything in it */
  folder?: boolean;
}

/** the hint beside a reopened name input, when the setting chose "Pick another name" */
export const NAME_TAKEN_HINT: string = 'name exists, try another';

export const NOT_CREATED_HINT: string = 'name exists, not created';
export const NOT_RENAMED_HINT: string = 'name exists, not renamed';
export const NOT_MOVED_TAKEN_HINT: string = 'name exists, not moved';
export const NOT_COPIED_TAKEN_HINT: string = 'name exists, not copied';
export const NOT_MOVED_HINT: string = "can't move a node under itself";

export type NameConflictChoice = 'open' | 'alter' | 'overwrite' | 'abort';

interface ConflictAction {
  label: string;
  value: NameConflictChoice;
  variant?: 'primary' | 'danger';
}

const FILE_ACTIONS: ConflictAction[] = [
  { label: 'Open existing', value: 'open' },
  { label: 'Pick another name', value: 'alter', variant: 'primary' },
  { label: 'Overwrite', value: 'overwrite', variant: 'danger' },
  { label: 'Abort', value: 'abort' },
];

const FOLDER_ACTIONS: ConflictAction[] = [
  { label: 'Pick another name', value: 'alter', variant: 'primary' },
  { label: 'Overwrite', value: 'overwrite', variant: 'danger' },
  { label: 'Abort', value: 'abort' },
];

/** the settings choices: ask, or always answer with one of the four */
export const NAME_CONFLICT_DEFAULTS: { value: 'ask' | NameConflictChoice; label: string }[] = [
  { value: 'ask', label: 'Ask every time' },
  { value: 'open', label: 'Open existing' },
  { value: 'alter', label: 'Pick another name' },
  { value: 'overwrite', label: 'Overwrite (the other file is deleted)' },
  { value: 'abort', label: 'Abort' },
];

/** the slice of the confirm controller a conflict needs */
export interface ConflictConfirm {
  ask(
    req: {
      type: string;
      title: string;
      message: string;
      actions: { label: string; value: string; variant?: 'primary' | 'danger' | 'default' }[];
      remember?: boolean;
      dismiss?: string;
    },
  ): Promise<string>;
  /** the settings default; absent or 'ask' = show the dialog */
  nameConflictDefault?(): string;
  /** the delete setting, where Overwrite sends the occupant; absent = trash, the setting's own default */
  delDest?(): synthesis.DelDest;
}

/**
 * `message` replaces the default, for a name taken by something other than a file or a
 * folder. A folder cannot open in the editor, so its dialog never offers Open existing, and
 * an Open existing default asks instead
 */
export async function askNameConflict(
  confirm: ConflictConfirm,
  conflict: NameConflict,
  message?: string,
): Promise<NameConflictChoice> {
  const folder: boolean = conflict.folder ?? false;
  const actions: ConflictAction[] = folder ? FOLDER_ACTIONS : FILE_ACTIONS;
  const offered: NameConflictChoice[] = actions.map((a: ConflictAction): NameConflictChoice => a.value);
  const preset: string | undefined = confirm.nameConflictDefault?.();
  const always: NameConflictChoice | undefined = offered.find((known: NameConflictChoice): boolean => known === preset);
  if (always) return always;
  const what: string = folder ? 'folder' : 'file';
  const gone: string = folder ? 'that folder and everything in it' : 'that file';
  const outcome: string = ((confirm.delDest?.() ?? 'trash') === 'trash')
                        ? `Overwrite moves ${gone} to the trash.`
                        : `Overwrite deletes ${gone} permanently. This cannot be undone.`;
  const told: string = `A ${what} named "${conflict.filename}" already exists at ${conflict.existingUri}. ${outcome}`;
  const choice: string = await confirm.ask({
    type: 'name-conflict',
    remember: false,
    title: 'Name already in use',
    message: message ?? told,
    actions,
    dismiss: 'abort',
  });
  return offered.find((known: NameConflictChoice): boolean => known === choice) ?? 'abort';
}

/**
 * remove the occupant through the delete command, to where the delete setting says. `as`
 * is how the caller knows the occupant: by `name` (the default, what the index resolved the
 * typed name to), a note or media goes by name, refused when the name resolves to a file
 * other than the occupant; by `uri` (a tree row gave its exact path), it goes at that uri.
 * Other files have no name in the index, so they always go by uri, and a folder goes by
 * uri with everything in it. true = the occupant is gone · false = it failed, and `fail`
 * already told the user why. Once it is gone, `gone` tells its open tabs, as a delete does
 */
export function createOverwrite(
  synth: {
    cmd: { delete(target: string, opts: { expectUri?: string; as?: 'uri'; recursive?: boolean }): Promise<unknown> };
  },
  fail: (title: string, error: unknown) => void,
  gone: (conflict: NameConflict) => void,
): (conflict: NameConflict, opts?: { as?: synthesis.kernel.As }) => Promise<boolean> {
  return async (conflict: NameConflict, opts?: { as?: synthesis.kernel.As }): Promise<boolean> => {
    try {
      const named: boolean = twine.isMarkdownFile(conflict.existingUri) || twine.isMediaFile(conflict.existingUri);
      const byName: boolean = named && (opts?.as ?? 'name') === 'name';
      if (conflict.folder) await synth.cmd.delete(conflict.existingUri, { as: 'uri', recursive: true });
      else if (byName) await synth.cmd.delete(conflict.filename, { expectUri: conflict.existingUri });
      else await synth.cmd.delete(conflict.existingUri, { as: 'uri' });
    } catch (e) {
      fail(`Could not delete the existing "${conflict.filename}"`, e);
      return false;
    }
    gone(conflict);
    return true;
  };
}

/**
 * settle a rename the name refused. true = applied · false = the caller reverts ·
 * 'retry' = the caller reverts and reopens the rename input · 'refused' = the caller
 * reverts and says why (the abort setting skipped the dialog)
 */
export async function resolveRenameConflict(
  conflict: NameConflict,
  ctx: {
    confirm: ConflictConfirm;
    openExisting(conflict: NameConflict): Promise<void>;
    /** true = the occupant is gone; false = it failed and the user was told */
    overwrite(conflict: NameConflict): Promise<boolean>;
    applyRename(): Promise<void>;
  },
): Promise<boolean | 'retry' | 'refused'> {
  const choice: NameConflictChoice = await askNameConflict(ctx.confirm, conflict);
  if (choice === 'open') await ctx.openExisting(conflict);
  if (choice === 'alter') return 'retry';
  if (choice === 'abort' && ctx.confirm.nameConflictDefault?.() === 'abort') return 'refused';
  if (choice !== 'overwrite') return false;
  if (!await ctx.overwrite(conflict)) return false;
  await ctx.applyRename();
  return true;
}
