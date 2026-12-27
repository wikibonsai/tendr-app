/**
 * the `Knowtree` command surface — the knowtree's handlers for the vault commands, plus the
 * mid-flow confirm dialogs (tree-remove, index-create, and the shared taken-name dialog).
 *
 * The sibling of `file/commands.ts`: the component's interface toward the shared
 * command vocabulary in `@wikibonsai/kernel-contract` (`COMMANDS`). The lifecycle here
 * enacts that catalog's write commands for the knowledge tree — `graft`/`prune` (add a
 * child link / remove-from-tree, promoting children), `rename`, and the index-file
 * create behind an "add under a zombie index" guard. It's the seam the eventual
 * `TendrCommand` envelope will dispatch through; nothing dispatches yet.
 *
 * Layering: orchestrates the vault commands + the per-pane `treeState`, surfacing
 * prompts through the injected `confirm` service. Extracted from Knowtree.svelte so the
 * component stays wiring + markup. Caudex-reactive values (the live tree, the active
 * filename) arrive as accessors, so this is a plain, unit-testable factory
 */

import { get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

import { NOT_MOVED_HINT, resolveRenameConflict } from '$lib/gui/interact/name-conflict';
import type { NameConflict } from '$lib/gui/interact/name-conflict';

import { settleCreateConflict, settleRenameOutcome } from '../taken-name';
import { performDrop, refusesMove } from './drag';
import type { KnowtreeState, KnowtreeCreateMode } from './state';
import { resolveCreateTarget } from './state';

/** the confirm service surface the lifecycle uses (see gui/context getConfirm) */
export interface ConfirmAsk {
  ask(
    opts: {
      type: string;
      title: string;
      message: string;
      actions: { label: string; value: string; variant?: string }[];
      remember?: boolean;
      dismiss?: string;
    },
  ): Promise<string>;
  /** the settings default for a taken name */
  nameConflictDefault?(): string;
}

export interface KnowtreeCommandDeps {
  treeState: KnowtreeState;
  /** the live knowtree (component derive, re-read each call) */
  getTree: () => kernel.CmdReturns<'tree'> | null;
  confirm: ConfirmAsk;
  navigate: {
    openByFilename: (name: string, opts?: { newTab?: boolean; focusEditor?: boolean }) => void;
    /** the occupant of a taken name may sit outside the index, so it opens by path */
    openFilePath: (path: string, displayName?: string, opts?: { newTab?: boolean; focusEditor?: boolean }) => Promise<void>;
  };
  cmd: Pick<kernel.Cmds, 'graft' | 'prune' | 'read' | 'rename' | 'status'>;
  /** the doctype-aware create (the add command), for a missing index file; resolves with where it landed */
  createDoc: (filename: string) => Promise<{ path: string }>;
  /** delete the file holding a taken name, as the delete setting says (createOverwrite) */
  overwriteOccupant: (conflict: NameConflict) => Promise<boolean>;
  /** once an Overwrite lands: the occupant's clean tabs show the file at `landed` (createFollowReplaced) */
  replaced: (occupant: string, landed: string) => Promise<void>;
  /** is this name a live node in the tree (for create-target resolution) */
  isKnownNode: (name: string) => boolean;
  /** the active editor file (create-target fallback) */
  getActiveFilename: () => string;
  /** tell the user a command failed, and why (the toast stack) */
  fail: (title: string, error: unknown) => void;
}

export interface KnowtreeCommands {
  /** remove node(s) from the tree, promoting their children (prune) — with confirm */
  removeFromTree(name: string): Promise<void>;
  /** open the index file that owns this node (petiole) */
  showLocation(name: string): Promise<void>;
  /** commit the inline create: add a `[[wikilink]]` child under the resolved target (graft) */
  commitCreate(): Promise<void>;
  /** commit the inline rename: rename the file + ripple its [[wikilinks]] */
  commitRename(): Promise<void>;
}

export function createKnowtreeCommands(deps: KnowtreeCommandDeps): KnowtreeCommands {
  const { treeState, getTree, confirm, navigate, cmd, createDoc, overwriteOccupant, replaced, isKnownNode, getActiveFilename, fail } = deps;
  const { selected, selectAnchor } = treeState;

  async function openOccupant(conflict: NameConflict): Promise<void> {
    await navigate.openFilePath(conflict.existingUri, twine.basename(conflict.existingUri), { focusEditor: true });
  }

  async function doTreeDelete(items: string[]): Promise<void> {
    if (!getTree()) return;
    // prune promotes each item's children; a refusal stops the rest
    for (const item of items) {
      try {
        await cmd.prune(item, { single: true });
      } catch (e) {
        fail(`Could not remove "${item}"`, e);
        return;
      }
    }
    treeState.clearSelection();
  }

  async function removeFromTree(name: string): Promise<void> {
    if (!getTree()) return;
    const sel = get(selected);
    const items: string[] = sel.size > 0 && sel.has(name) ? Array.from(sel) : [name];
    const count = items.length;
    const message: string = count > 1
                          ? `Remove ${count} nodes from the tree? Their children will be promoted up one level. No files will be deleted.`
                          : `Remove "${name}" from the tree? Its children will be promoted up one level. No files will be deleted.`;
    const choice: string = await confirm.ask({
      type: 'tree-remove',
      title: 'Remove from Tree',
      message,
      actions: [{ label: 'Remove', value: 'remove', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }],
    });
    if (choice === 'remove') await doTreeDelete(items);
  }

  async function showLocation(name: string): Promise<void> {
    if (!getTree()) return;
    let status: kernel.CmdReturns<'status'>;
    try {
      status = await cmd.status(name);
    } catch (e) {
      fail(`Could not show the location of "${name}"`, e);
      return;
    }
    // a node off the tree has no owning index
    if (status.tree.index) navigate.openByFilename(status.tree.index, { newTab: false });
  }

  // graft a link (no file is created) under the target, or the root when there is none
  async function graftLink(nodeName: string, targetNode: string | null): Promise<void> {
    const tree: kernel.CmdReturns<'tree'> | null = getTree();
    if (!tree) return;
    await cmd.graft(nodeName, targetNode ?? tree.root, { zombie: true });
  }

  // Add a child link; if the target index node has no file yet, prompt to create it.
  async function addChildLink(nodeName: string, targetNode: string | null): Promise<void> {
    try {
      await graftLink(nodeName, targetNode);
    } catch (e) {
      if (!(e instanceof synthesis.MissingIndexError)) throw e;
      // can't add children under an index node whose doctype file was never created
      const choice: string = await confirm.ask({
        type: 'index-create',
        title: 'Create Index File',
        message: `In order to add children to the index node "${e.filename}", you must create its index file.`,
        actions: [{ label: 'Create index file', value: 'create', variant: 'primary' }, { label: 'Cancel', value: 'cancel' }],
      });
      if (choice === 'create') await createIndexAndAdd(e.filename, nodeName, targetNode);
    }
  }

  /** `landed` runs once the index file is on disk */
  async function createIndexAndAdd(
    indexFile: string,
    nodeName: string,
    targetNode: string | null,
    landed?: (path: string) => Promise<void>,
  ): Promise<void> {
    let created: { path: string };
    try {
      // the add command: the `i.` prefix picks the index doctype's dir and scaffold
      created = await createDoc(indexFile);
    } catch (e) {
      // a taken name is the caller's to settle (the shared conflict dialog)
      if (e instanceof synthesis.DuplicateFilenameError) throw e;
      fail(`Could not create the index file "${indexFile}"`, e);
      return;
    }
    if (landed) await landed(created.path);
    await graftLink(nodeName, targetNode);   // retry: the index file now exists
  }

  // the tree's own move, so an entry keeps its children; a name with no bullet is placed
  async function moveEntry(name: string, target: string | null): Promise<void> {
    const tree: kernel.CmdReturns<'tree'> | null = getTree();
    if (!tree) return;
    if (refusesMove(tree, name, target)) {
      treeState.flashRefusedHint(NOT_MOVED_HINT);
      return;
    }
    await performDrop(cmd, [name], target ?? tree.root, 'inside');
  }

  async function commitCreate(): Promise<void> {
    // takeCreate closes the input FIRST, so its unmount blur has nothing left to cancel
    const create: { mode: KnowtreeCreateMode; target: string | null; value: string } | null = treeState.takeCreate();
    const raw: string = create?.value.trim() ?? '';
    if (!raw || !create || !getTree()) return;

    // link-only: add a `[[wikilink]]` reference to the index — no file is created.
    // the note stays a zombie until it's created (click-to-create). branch adds get
    // the `i.` index prefix so they read as index nodes.
    const clean: string = raw.toLowerCase().replace(/\s+/g, '-');
    const nodeName: string = create.mode === 'branch' ? `i.${clean}` : clean;
    // context-menu target wins; else the COMMITTED selection (selectAnchor, hover-stable),
    // else the active file — and a stale target falls back to root.
    const targetNode: string | null = resolveCreateTarget(create.target, get(selectAnchor), getActiveFilename(), isKnownNode);
    // a create writes a link and no file, so a taken name means taken in the TREE: a second
    // entry would be an outline error. A note outside the tree joins it by being linked.
    if (isKnownNode(nodeName)) {
      await settleCreateConflict({ filename: nodeName, existingUri: '' }, {
        confirm,
        hints: treeState,
        message: `"${nodeName}" is already in the tree. Overwrite moves it here, with its children.`,
        openExisting: async (): Promise<void> => { navigate.openByFilename(nodeName, { focusEditor: true }); },
        overwrite: async (): Promise<boolean> => { await moveEntry(nodeName, targetNode); return true; },
        create: async (): Promise<void> => undefined,   // moving it WAS the create
        reopen: (): void => treeState.startCreate(create.mode, create.target, create.value),
      });
      return;
    }
    try {
      await addChildLink(nodeName, targetNode);
    } catch (e) {
      if (!(e instanceof synthesis.DuplicateFilenameError)) throw e;
      // the one file a create writes is a missing index file; its name already exists elsewhere
      // on disk. same four answers as the file tree (taken-name.ts); overwrite re-creates
      // the index and still attaches the node where the user asked.
      const occupant: string = e.existingUri;
      await settleCreateConflict(e, {
        confirm,
        hints: treeState,
        openExisting: openOccupant,
        overwrite: overwriteOccupant,
        create: (): Promise<void> => createIndexAndAdd(e.filename, nodeName, targetNode, (landed: string): Promise<void> => replaced(occupant, landed)),
        reopen: (): void => treeState.startCreate(create.mode, create.target, create.value),
      });
    }
  }

  async function commitRename(): Promise<void> {
    // takeRename closes the input FIRST, so its unmount blur has nothing left to cancel
    const commit: { oldName: string; newName: string } | null = treeState.takeRename();
    if (!commit) return;
    const rename = async (): Promise<void> => {
      await cmd.rename(commit.oldName, commit.newName);
      // carry the selection to the renamed cell — the old name no longer exists,
      // so leaving it selected would drop the highlight.
      treeState.selectOnly(commit.newName);
    };
    try {
      await rename();
    } catch (e) {
      if (!(e instanceof synthesis.DuplicateFilenameError)) throw e;
      // the new name is taken: the shared dialog, then the shared settle (taken-name.ts).
      // nothing to revert: the cell never changed, caudex still holds the old name.
      const occupant: string = e.existingUri;
      const outcome: boolean | 'retry' | 'refused' = await resolveRenameConflict(e, {
        confirm,
        openExisting: openOccupant,
        overwrite: overwriteOccupant,
        applyRename: async (): Promise<void> => {
          await rename();
          // the renamed note keeps its folder: the index says where it landed
          const landed: string = (await cmd.read(commit.newName)).uri;
          await replaced(occupant, landed);
        },
      });
      settleRenameOutcome(outcome, {
        confirm,
        hints: treeState,
        reopen: (): void => treeState.startRename(commit.oldName, commit.newName),
      });
    }
  }

  return {
    removeFromTree,
    showLocation,
    commitCreate,
    commitRename,
  };
}
