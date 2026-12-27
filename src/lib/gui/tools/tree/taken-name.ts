/**
 * A taken name, the half both trees share.
 *
 * The file tree and the knowledge tree each create and rename through their own commands,
 * and both can be refused with a synth-core DuplicateFilenameError. The dialog lives in
 * `gui/interact/name-conflict.ts`; what each answer DOES to the tree, and the pills that
 * say why when the settings default skipped the dialog, live here once. Each tree state
 * spreads `createNameHints()` (like `createTreeSelection()`), and each tree's commands
 * settle a conflict through `settleCreateConflict` / `settleRenameOutcome`, supplying only
 * the tree-specific moves (reopen the input, open the occupant, redo the write).
 *
 * A pill shows only when the SETTING answered: the dialog already said why.
 */

import { writable, type Writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';

import { askNameConflict, NAME_TAKEN_HINT, NOT_CREATED_HINT, NOT_RENAMED_HINT } from '$lib/gui/interact/name-conflict';
import type { ConflictConfirm, NameConflict, NameConflictChoice } from '$lib/gui/interact/name-conflict';

type TitleCase = Parameters<typeof synthesis.ripple.syncedTitle>[3];

export interface NameHints {
  /** a brief note beside the open name input; null = none */
  nameHint: Writable<string | null>;
  flashNameHint(text: string): void;
  /** a brief note where a closed name input was; null = none */
  refusedHint: Writable<{ text: string; rect: DOMRect | null } | null>;
  flashRefusedHint(text: string, rect?: DOMRect): void;
  /** where the name input last opened (TreeRenameInput reports it) */
  noteInputRect(rect: DOMRect): void;
}

const NAME_HINT_MS: number = 2500;

export function createNameHints(): NameHints {
  const nameHint: Writable<string | null> = writable(null);
  let nameHintTimer: ReturnType<typeof setTimeout> | null = null;
  const refusedHint: Writable<{ text: string; rect: DOMRect | null } | null> = writable(null);
  let refusedHintTimer: ReturnType<typeof setTimeout> | null = null;
  let inputRect: DOMRect | null = null;

  return {
    nameHint,
    flashNameHint(text: string): void {
      if (nameHintTimer) clearTimeout(nameHintTimer);
      nameHint.set(text);
      nameHintTimer = setTimeout((): void => { nameHint.set(null); }, NAME_HINT_MS);
    },
    refusedHint,
    flashRefusedHint(text: string, rect: DOMRect | null = inputRect): void {
      if (refusedHintTimer) clearTimeout(refusedHintTimer);
      refusedHint.set({ text, rect });
      refusedHintTimer = setTimeout((): void => { refusedHint.set(null); }, NAME_HINT_MS);
    },
    noteInputRect(rect: DOMRect): void { inputRect = rect; },
  };
}

/** A cell can show a title while rename edits the filename: what the rename does to that
 *  title. null when the cell shows the filename (an undeclared title IS the filename). */
export function renameNote(label: string, filename: string, newName: string, titleCase: TitleCase): string | null {
  if (!label || label === filename) return null;
  // a title that follows the filename changes with any other name
  if (synthesis.ripple.syncedTitle(label, filename, '', titleCase) === label) {
    return `renaming file, title stays "${label}"`;
  }
  const next: string = synthesis.ripple.syncedTitle(
    label, filename, newName.trim() || filename, titleCase,
  );
  return next === label ? 'renaming file, title follows filename' : `renaming file, title becomes "${next}"`;
}

/** the setting skipped the dialog, so nothing has said why the input came back */
function hintIfAlterPreset(confirm: ConflictConfirm, hints: NameHints): void {
  if (confirm.nameConflictDefault?.() === 'alter') hints.flashNameHint(NAME_TAKEN_HINT);
}

export interface CreateConflictCtx {
  confirm: ConflictConfirm;
  hints: NameHints;
  /** the dialog text, when the name is taken by something other than a file */
  message?: string;
  openExisting(conflict: NameConflict): Promise<void>;
  /** remove the occupant (createOverwrite): true = gone; false = failed, the user was told */
  overwrite(conflict: NameConflict): Promise<boolean>;
  /** the create again, once the occupant is gone */
  create(): Promise<void>;
  /** reopen the name input prefilled with the attempted name */
  reopen(): void;
}

/** Settle a create the name refused. The input is already closed when this runs. */
export async function settleCreateConflict(conflict: NameConflict, ctx: CreateConflictCtx): Promise<void> {
  const choice: NameConflictChoice = await askNameConflict(ctx.confirm, conflict, ctx.message);
  if (choice === 'open') {
    await ctx.openExisting(conflict);
  } else if (choice === 'overwrite') {
    // a failed overwrite was already told; give the name back to try again
    if (await ctx.overwrite(conflict)) await ctx.create();
    else ctx.reopen();
  } else if (choice === 'alter') {
    ctx.reopen();
    hintIfAlterPreset(ctx.confirm, ctx.hints);
  } else if (ctx.confirm.nameConflictDefault?.() === 'abort') {
    ctx.hints.flashRefusedHint(NOT_CREATED_HINT);
  }
}

export interface RenameOutcomeCtx {
  confirm: ConflictConfirm;
  hints: NameHints;
  /** reopen the rename input prefilled with the attempted name */
  reopen(): void;
}

/** React to a settled rename (resolveRenameConflict's answer): true = applied, nothing to
 *  do · false = nothing · 'retry' = reopen · 'refused' = say why. */
export function settleRenameOutcome(outcome: boolean | 'retry' | 'refused', ctx: RenameOutcomeCtx): void {
  if (outcome === true) return;
  if (outcome === 'retry') {
    ctx.reopen();
    hintIfAlterPreset(ctx.confirm, ctx.hints);
  }
  if (outcome === 'refused') ctx.hints.flashRefusedHint(NOT_RENAMED_HINT);
}
