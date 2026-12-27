/**
 * editor command surface — the editor's interface toward the shared command
 * vocabulary: the `COMMANDS` catalog in `@wikibonsai/kernel-contract`.
 *
 * The rename family here is the editor's ENACTMENT of the catalog write commands
 * `rename` (file), `rehead` (header), and `retyperef` (reference type) — whose
 * `appSurface` entries name exactly these editor rename paths ("rename input" /
 * "header rename" / "reftype rename"). Naming mirrors that vocabulary on purpose;
 * it's the seam the eventual `TendrCommand` envelope (`design--command-envelope.md`)
 * will dispatch through — though nothing dispatches yet (no new abstraction pre-release).
 *
 * All vault mutation routes through the injected `cmd` contract — the editor
 * component never reaches into core internals (caudex, etc.) to make changes.
 * Each command returns the affected file paths.
 * An attr rename onto a key that already exists in some docs (synth-core's `AttrExistsError`)
 * asks through the injected `confirm` (the app's shared confirm modal) before
 * retyping again with `merge`; a cancel changes nothing.
 * Extracted from Editor.svelte so the component stays wiring + markup; this is a
 * plain, unit-testable factory
 */

import { kernel, twine, AttrExistsError } from '@wikibonsai/synth-core';

import type { ConfirmRequest } from '$lib/gui/interact/confirm';

/** the commands the editor speaks (synth.cmd — vault-wide file/header/type renames) */
export interface EditorCommandCmd {
  rename(oldName: string, newName: string): Promise<{ changed: string[] }>;
  rehead(name: string, oldHeader: string, newHeader: string): Promise<{ changed: string[] }>;
  /** `merge`: a doc where the new key already exists renames too, its values merged under it (the kernel `Retype` opts) */
  retype(oldKey: string, newKey: string, kind: 'doc' | 'ref' | 'attr' | 'link', opts?: { merge?: boolean }): Promise<{ changed: string[] }>;
}

/** the confirm surface the attr merge asks through, a structural subset of ConfirmController */
export interface EditorCommandConfirm {
  ask: (req: ConfirmRequest) => Promise<string>;
}

export interface EditorCommandDeps {
  cmd: EditorCommandCmd;
  confirm: EditorCommandConfirm;
  /** tell the user a rename failed, and why (the toast stack) */
  fail: (title: string, error: unknown) => void;
}

/** the confirm action that retypes again with `merge` */
const ATTR_MERGE: string = 'merge';

/** the merge question an attr rename onto an existing key asks; each doc named by its basename */
function attrMergeRequest(exists: AttrExistsError): ConfirmRequest {
  const docs: string = exists.existsIn.map((uri: string): string => `- ${twine.basename(uri)}\n`).join('');
  return {
    type: 'attr-merge',
    title: 'Attribute exists',
    message: `attr '${exists.newKey}' already exists in the following docs:\n`
           + docs
           + 'continue with rename anyway?',
    actions: [
      { label: 'Continue', value: ATTR_MERGE, variant: 'primary' },
      { label: 'Cancel', value: 'cancel' },
    ],
    // a merge is a per-rename decision: the dialog is never silenced
    remember: false,
    dismiss: 'cancel',
  };
}

/** the discriminant the editor's rename modal carries (context-menu → modal) */
export type RenameKind = 'rename-file' | 'rename-header' | 'rename-attr';

export interface EditorCommands {
  /** rename a file and sync its wikilinks (catalog command `rename`) */
  rename(oldName: string, newName: string): Promise<string[]>;
  /**
   * rewrite a #header fragment across wikilinks / wikiembeds (catalog command `rehead`;
   * the command requires the doc whose header changed)
   */
  rehead(oldHeader: string, newHeader: string, filename: string): Promise<string[]>;
  /** rename a caml/yaml reference type across the vault (catalog command `retyperef`) */
  retyperef(oldKey: string, newKey: string): Promise<string[]>;
  /**
   * dispatch the rename-modal discriminant to the right command; returns the
   * affected file paths (the seam's proto-ChangePlan)
   */
  applyRename(
    kind: RenameKind,
    oldValue: string,
    newValue: string,
    opts?: { headerFilename?: string },
  ): Promise<string[]>;
  /**
   * the rename modal's confirm: applyRename, with any failure told to the user instead of
   * rejected, since the modal's onconfirm has no caller to reject to
   */
  confirmRename(
    kind: RenameKind,
    oldValue: string,
    newValue: string,
    opts?: { headerFilename?: string },
  ): Promise<void>;
}

export function createEditorCommands(deps: EditorCommandDeps): EditorCommands {
  const { cmd, confirm, fail } = deps;

  async function rename(oldName: string, newName: string): Promise<string[]> {
    return (await cmd.rename(oldName, newName)).changed;
  }

  async function rehead(oldHeader: string, newHeader: string, filename: string): Promise<string[]> {
    // the command needs the doc whose header changed (the editor always knows it)
    return (await cmd.rehead(filename, oldHeader, newHeader)).changed;
  }

  async function retyperef(oldKey: string, newKey: string): Promise<string[]> {
    // the editor's rename-type = caml/yaml KEY renames (the attr kind)
    try {
      return (await cmd.retype(oldKey, newKey, kernel.TERM.MODEL.REF.ATTR)).changed;
    } catch (e: unknown) {
      // the new key already exists: the user decides whether the rename merges into it
      if (!(e instanceof AttrExistsError)) throw e;
      const choice: string = await confirm.ask(attrMergeRequest(e));
      if (choice !== ATTR_MERGE) return [];
      return (await cmd.retype(oldKey, newKey, kernel.TERM.MODEL.REF.ATTR, { merge: true })).changed;
    }
  }

  function applyRename(
    kind: RenameKind,
    oldValue: string,
    newValue: string,
    opts?: { headerFilename?: string },
  ): Promise<string[]> {
    switch (kind) {
      case 'rename-file':
        return rename(oldValue, newValue);
      case 'rename-header': {
        // the rehead command requires the doc whose header changed (the kernel signature);
        // the editor's context menu always knows it — a missing one is a wiring bug
        const headerFilename: string | undefined = opts?.headerFilename;
        if (!headerFilename) {
          return Promise.reject(new Error('rename-header needs the doc whose header changed'));
        }
        return rehead(oldValue, newValue, headerFilename);
      }
      case 'rename-attr':
        return retyperef(oldValue, newValue);
      default: {
        const _exhaustive: never = kind;
        throw new Error(`unknown rename kind: ${String(_exhaustive)}`);
      }
    }
  }

  async function confirmRename(
    kind: RenameKind,
    oldValue: string,
    newValue: string,
    opts?: { headerFilename?: string },
  ): Promise<void> {
    try {
      await applyRename(kind, oldValue, newValue, opts);
    } catch (e: unknown) {
      fail(`Could not rename "${oldValue}"`, e);
    }
  }

  return { rename, rehead, retyperef, applyRename, confirmRename };
}
