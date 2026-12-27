/**
 * the `FileTree` command surface — the file-tree's handlers for the vault commands, plus the
 * mid-flow confirm dialogs (create, move and drop conflicts, multi/single/folder delete: each says whether the
 * item goes to the trash or is deleted for good, as the delete setting answers).
 *
 * This is the component's interface toward the shared command vocabulary in
 * `@wikibonsai/kernel-contract` (`COMMANDS`): the lifecycle here (create / rename /
 * move / delete / open) is the file-tree's ENACTMENT of that catalog's write commands
 * (`add`, `rename`, `move`, `del` — whose `appSurface` entries name exactly these
 * paths). Naming mirrors that vocabulary on purpose; it's the seam the eventual
 * `TendrCommand` envelope (`design--command-envelope.md`) will dispatch through —
 * though nothing dispatches yet (no new abstraction pre-release).
 *
 * Layering: this orchestrates the pure disk ops in `actions.ts` + the coordinated
 * `file-ops` primitives + the tree model + the per-pane `treeState`, and surfaces
 * prompts through the injected `confirm` service. Extracted from FileTree.svelte so
 * the component stays wiring + markup. Reactive locals the component owns (the live
 * tree, the reactivity kick) are passed in as accessors, so this module is a plain,
 * unit-testable factory
 */

import { get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';

import { namesList } from '$lib/gui/interact/confirm';
import type { NameRequest } from '$lib/gui/interact/confirm';
import { deleteLabel, deleteQuestion } from '$lib/gui/interact/del-dest';
import { askNameConflict, NOT_COPIED_TAKEN_HINT, NOT_MOVED_TAKEN_HINT } from '$lib/gui/interact/name-conflict';
import type { NameConflict, NameConflictChoice } from '$lib/gui/interact/name-conflict';

import { settleCreateConflict, settleRenameOutcome } from '../taken-name';

import type { FileSystemNode, FileTreeFocusNode, RenameDetail } from './types';
import type { FileTreeState } from './state';
import type { CopyFs, FsAdapter, PathAdapter } from './actions';
import { copyToDisk, createOnDisk, moveOnDisk, deleteFromDisk } from './actions';
import { findChildByName, findNodeByPath, generateUniqueName, resolveCreateParentPath } from './utils';
import { log } from '$lib/system/logger';

const flog = log.scope('filetree');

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
  /** a name input prefilled with `value`, confirmed by a button saying `label`: the name typed, or null on Cancel */
  askName(req: NameRequest): Promise<string | null>;
  /** the settings default for a taken name */
  nameConflictDefault?(): string;
}

/** the app-level callbacks the tree emits after a successful mutation */
export interface FileCommandCallbacks {
  onopen?:   (detail: { path: string; name: string; content: string; newTab?: boolean }) => void;
  oncreate?: (detail: { path: string; name: string; type: 'file' | 'folder' }) => void;
  onrename?: (detail: RenameDetail) => void | boolean | 'retry' | 'refused' | Promise<void | boolean | 'retry' | 'refused'>;
  ondelete?: (detail: { path: string; name: string; type: string }) => void;
  onreveal?: (detail: { path: string }) => void;
}

/** a file as the HTML drop hands it over: its name, and its bytes on request (a `File`) */
export interface DroppedFile {
  name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface FileCommandDeps {
  /** file mutations route through the coordinated fs (marked writes); dirs stay raw */
  coordFs: FsAdapter;
  /** dropped bytes land through the raw guarded fs, as bytes, outside the coordinated write funnel */
  rawFs: CopyFs;
  /** synth-core's taken-name check: the file that holds the name a dropped file asks for, or null */
  takenName: (path: string) => Promise<synthesis.TakenName | null>;
  /**
   * synth-core's cold sync: folds the files no watcher saw into the index, a landed copy among
   * them (the watcher drops an event for a path the app wrote within the last second, as an
   * Overwrite's delete just did). Resolves with the paths applied; rejects on a failed read
   */
  syncExternal: () => Promise<number>;
  path: PathAdapter;
  /** doctype-aware scaffolder passed to createOnDisk (null → empty write) */
  createDoc: (name: string, opts?: { parentDir?: string }) => Promise<{ path: string; filename: string } | null>;
  read: (uri: string) => Promise<{ content: string }>;
  reveal: (path: string) => Promise<void>;
  confirm: ConfirmAsk;
  /** where a delete sends the file, as the "When a file is deleted" setting says: the confirm says which */
  delDest: () => synthesis.DelDest;
  /** the open notes at or under a path whose edits wait on an explicit save: the delete confirm names them */
  unsavedAt: (path: string) => string[];
  /** remove the file holding a taken name (createOverwrite): true = gone; false = failed, the user was told */
  overwriteOccupant: (conflict: NameConflict, opts?: { as?: synthesis.kernel.As }) => Promise<boolean>;
  /** once an Overwrite lands: the occupant's clean tabs show the file at `landed` (createFollowReplaced) */
  replaced: (occupant: string, landed: string) => Promise<void>;
  /** tell the user a mutation failed, and why (the toast store) */
  fail: (title: string, error: unknown) => void;
  treeState: FileTreeState;
  /** the live tree root (component `$state`) */
  getTree: () => FileSystemNode | null;
  /** kick Svelte reactivity after an in-place tree mutation */
  invalidate: () => void;
  /** stable per-cell id generator */
  genId: () => string;
  callbacks: FileCommandCallbacks;
}

/** the item a drop found a taken name for, and how it lands once the dialog answers */
interface TakenDrop {
  /** the dropped item's own name, as the name input's message says it */
  name: string;
  /** a Markdown note: a bare name picked for it keeps .md (utils.ts isMarkdownRename) */
  note: boolean;
  /** what the item does on landing: picks the name input's button and its message's verb */
  action: 'Move' | 'Copy';
  /** the hint at the dropped row when the setting answered Abort */
  hint: string;
  /** land the item in the target folder under `name`; a name taken too asks again. Resolves with where it landed, or null */
  land(name: string): Promise<string | null>;
}

const LANDS: Record<TakenDrop['action'], string> = { Move: 'moves into', Copy: 'is copied into' };
/** a copy saves a new file under the name, so its button says Save */
const NAME_BUTTONS: Record<TakenDrop['action'], string> = { Move: 'Move', Copy: 'Save' };

export interface FileCommands {
  openFile(detail: { path: string; name: string; newTab?: boolean }): Promise<void>;
  startCreateNode(nodeType: 'file' | 'folder'): Promise<void>;
  cancelCreateNode(): void;
  confirmCreateNode(detail: { path: string; name: string }): Promise<void>;
  startRenameNode(): void;
  cancelRenameNode(): void;
  renameNode(detail: { path: string; newName: string }): Promise<void>;
  /** `rect` is where the drop landed (the row, or the pointer): a drop the setting refuses says why there */
  performMove(detail: { sourcePath: string; targetPath: string; rect?: DOMRect }): Promise<void>;
  cancelMove(): void;
  /** copy files dropped from outside the app into the folder, each in turn; `rect` as for performMove */
  dropFiles(detail: { files: DroppedFile[]; targetPath: string; rect?: DOMRect }): Promise<void>;
  startDeleteNode(detail: { nodePath: string; nodeName: string; nodeType: string }): Promise<void>;
  reveal(detail: { nodePath: string; nodeType: string }): Promise<void>;
}

export function createFileCommands(deps: FileCommandDeps): FileCommands {
  const { coordFs, path, createDoc, read, reveal: revealPath, confirm, treeState, getTree, invalidate, genId, callbacks } = deps;
  const { focusNode, renameValue, selected } = treeState;

  // open file

  async function openFile(detail: { path: string; name: string; newTab?: boolean }): Promise<void> {
    treeState.clearSelection();   // modeless: opening a file drops any handle selection
    try {
      // media files: skip text read, just pass path
      if (twine.isMediaFile(detail.path)) {
        callbacks.onopen?.({ path: detail.path, name: detail.name, content: '', newTab: detail.newTab });
        return;
      }
      const { content } = await read(detail.path);
      callbacks.onopen?.({ path: detail.path, name: detail.name, content, newTab: detail.newTab });
    } catch (error) {
      deps.fail(`Could not open "${detail.name}"`, error);
    }
  }

  // create

  async function startCreateNode(nodeType: 'file' | 'folder'): Promise<void> {
    const fileTree = getTree();
    if (!fileTree) return;
    try {
      const defaultName: string = nodeType === 'folder' ? 'New Folder' : 'untitled.md';
      const focus = get(focusNode);

      // create at the SELECTED location — the focused folder / focused file's folder, or
      // root when the root is selected / nothing is (see resolveCreateParentPath).
      const parentPath: string = resolveCreateParentPath(fileTree.path, focus.path, focus.type);
      const parentNode: FileSystemNode = findNodeByPath(fileTree, parentPath) ?? fileTree;

      const finalName: string = generateUniqueName(defaultName, parentNode.children || []);

      const newNode: FileSystemNode = {
        path: parentPath,
        name: finalName,
        type: nodeType,
        children: nodeType === 'folder' ? [] : undefined,
        expanded: false,
        id: genId(),
      };

      if (!parentNode.children) parentNode.children = [];
      parentNode.children.unshift(newNode);
      parentNode.expanded = true;

      treeState.resetFocus({
        path: newNode.path,
        name: newNode.name,
        type: newNode.type,
        id: newNode.id,
        isCreatingNewNode: true,
      });
      invalidate();
    } catch (err) {
      flog.error(`failed to start ${nodeType} creation:`, err);
    }
  }

  function cancelCreateNode(): void {
    const fileTree = getTree();
    const focus = get(focusNode);
    if (!fileTree || !focus?.path || !focus.id) return;
    try {
      const parentNode: FileSystemNode | null = findNodeByPath(fileTree, focus.path);
      if (parentNode?.children) {
        // by id: the typed name is on the row, and a sibling can hold the same name
        parentNode.children = parentNode.children.filter(c => c.id !== focus.id);
      }
      invalidate();
    } catch (err) {
      flog.error('failed to cancel creation:', err);
    } finally {
      treeState.resetFocus();
    }
  }

  async function confirmCreateNode(detail: { path: string; name: string }): Promise<void> {
    if (!getTree()) return;
    const { path: parentPath, name: typedName } = detail;
    if (!parentPath || !typedName) return;

    const focus = get(focusNode);
    const nodeType: 'file' | 'folder' = focus.type;
    // a bare file name is a Markdown note, as a rename treats it (utils.ts isMarkdownRename)
    const nodeName: string = (nodeType === 'file' && twine.getFileExt(typedName) === '')
                           ? typedName + twine.MD_EXT
                           : typedName;
    const focusId = focus.id;
    treeState.resetFocus();

    // a taken name goes on to the conflict dialog; any other failure tells the user. `landed`
    // runs once the file is on disk, before the tree announces it: an Overwrite's followed tab
    // is then the one the auto-open focuses
    const create = async (landed?: (absPath: string) => Promise<void>): Promise<void> => {
      try {
        const result = await createOnDisk(coordFs, path, getTree, parentPath, nodeName, nodeType, focusId, createDoc);
        if (result) {
          if (landed) await landed(result.absPath);
          callbacks.oncreate?.({ path: result.absPath, name: nodeName, type: nodeType });
          invalidate();
        }
      } catch (e) {
        if (e instanceof synthesis.DuplicateFilenameError) throw e;
        deps.fail(`Could not create "${nodeName}"`, e);
        invalidate();   // the placeholder cell is already gone
      }
    };
    try {
      await create();
    } catch (e) {
      if (!(e instanceof synthesis.DuplicateFilenameError)) throw e;
      const occupant: string = e.existingUri;
      // the name is taken: don't let the new cell vanish silently (shared settle, see taken-name.ts)
      await settleCreateConflict(e, {
        confirm,
        hints: treeState,
        // the occupant opens under its own name (a note's `.md`, a media file's own extension)
        openExisting: async (conflict: NameConflict): Promise<void> => {
          callbacks.onopen?.({ path: conflict.existingUri, name: twine.basename(conflict.existingUri), content: '' });
        },
        overwrite: deps.overwriteOccupant,
        create: (): Promise<void> => create((landed: string): Promise<void> => deps.replaced(occupant, landed)),
        reopen: (): void => {
          // re-open the inline create input at the SAME folder, prefilled with the attempted
          // name to tweak (createOnDisk already removed the original placeholder). the folder
          // comes from the live tree: a listing may have replaced it while the dialog waited
          const live: FileSystemNode | null = getTree();
          if (!live) return;
          const parentNode: FileSystemNode = findNodeByPath(live, parentPath) ?? live;
          const id: string = genId();
          if (!parentNode.children) parentNode.children = [];
          parentNode.children.unshift({
            path: parentPath, name: nodeName, type: nodeType,
            children: nodeType === 'folder' ? [] : undefined, expanded: false, id,
          });
          parentNode.expanded = true;
          treeState.resetFocus({ path: parentPath, name: nodeName, type: nodeType, id, isCreatingNewNode: true });
          invalidate();
        },
      });
    }
  }

  // rename

  function startRenameNode(): void {
    // the vault root is never renamed from the tree
    if (get(focusNode).path === getTree()?.path) return;
    // the input opens holding the row's disk name
    renameValue.set(get(focusNode).name);
    focusNode.update(f => ({ ...f, isRenamingNode: true }));
    invalidate();
  }

  function cancelRenameNode(): void {
    const { path: nodePath, name: nodeName }: FileTreeFocusNode = get(focusNode);
    // keep the (unchanged) cell as the cursor so its highlight survives the cancel.
    treeState.resetFocus(nodePath ? { type: 'file', path: nodePath, name: nodeName } : { type: 'file' });
    invalidate();
  }

  async function renameNode(detail: { path: string; newName: string }): Promise<void> {
    const fileTree = getTree();
    if (!fileTree) return;
    const { path: nodePath, newName: typedName } = detail;
    const nodeType: 'file' | 'folder' = get(focusNode).type;
    // a note renamed to a bare name stays a Markdown note (utils.ts isMarkdownRename), so the
    // cell, the disk and the notices all carry the .md name
    const bareNote: boolean = (nodeType === 'file')
                           && nodePath.endsWith(twine.MD_EXT)
                           && (twine.getFileExt(typedName) === '');
    const newName: string = (typedName && bareNote) ? typedName + twine.MD_EXT : typedName;
    if (!newName || newName === get(focusNode).name) {
      cancelRenameNode();
      return;
    }
    const oldName: string = twine.basename(nodePath) || get(focusNode).name;   // original basename (with ext)
    // the input closes; the row keeps its disk name until the handler answers
    treeState.resetFocus({ type: nodeType, path: nodePath, name: oldName });
    invalidate();
    let newPath: string;
    try {
      newPath = await path.join(await path.dirname(nodePath), newName);
    } catch (e) {
      deps.fail(`Could not rename "${oldName}"`, e);
      return;
    }
    // onrename applies the rename to disk and answers what the row shows (rename.ts RenameOutcome)
    let applied: void | boolean | 'retry' | 'refused';
    try {
      applied = await callbacks.onrename?.({ oldPath: nodePath, newPath, newName, type: nodeType });
    } catch (e) {
      // the vault refused or the disk failed: say why; the row keeps its disk name
      deps.fail(`Could not rename "${oldName}"`, e);
      applied = false;
    }
    if (applied === true) {
      // the rename landed: the row in the live tree takes the new name, the cursor follows it
      const tree: FileSystemNode | null = getTree();
      const row: FileSystemNode | null = tree ? findNodeByPath(tree, nodePath) : null;
      if (row) {
        row.name = newName;
        row.path = newPath;
      }
      treeState.resetFocus({ type: nodeType, path: newPath, name: newName });
      invalidate();
    }
    // declined / 'retry' / 'refused' settle the same way in both trees (taken-name.ts)
    settleRenameOutcome(applied === undefined ? false : applied, {
      confirm,
      hints: treeState,
      // the input reopens on the row, holding its disk name
      reopen: startRenameNode,
    });
  }

  // move (drag-and-drop)

  async function performMove(detail: { sourcePath: string; targetPath: string; rect?: DOMRect }): Promise<void> {
    const fileTree = getTree();
    if (!fileTree) return;
    const { sourcePath, targetPath, rect } = detail;
    if (!sourcePath || !targetPath) return;
    const sourceNode: FileSystemNode | null = findNodeByPath(fileTree, sourcePath);
    if (!sourceNode) return;
    await moveInto(sourceNode, targetPath, sourceNode.name, rect);
  }

  /** move the item into the folder under `name`; a folder that already holds the name asks first. Resolves with where it landed, or null */
  async function moveInto(item: FileSystemNode, targetPath: string, name: string, rect?: DOMRect): Promise<string | null> {
    const fileTree = getTree();
    if (!fileTree) return null;
    const sourcePath: string = item.path;
    // the item's own folder holds the item itself, and that drop changes nothing (moveOnDisk says so with null)
    const occupant: FileSystemNode | null = findChildByName(fileTree, targetPath, name);
    const drop: TakenDrop = {
      name: item.name,
      note: item.type === 'file' && item.path.endsWith(twine.MD_EXT),
      action: 'Move',
      hint: NOT_MOVED_TAKEN_HINT,
      land: (picked: string): Promise<string | null> => moveInto(item, targetPath, picked, rect),
    };
    if (occupant && occupant.path !== sourcePath) {
      // the folder's row holds the occupant, so the dialog names it at its exact path
      const folder: boolean = occupant.type === 'folder';
      const conflict: NameConflict = {
        filename: folder ? occupant.name : twine.filename(occupant.path),
        existingUri: occupant.path,
        folder,
      };
      return settleDropConflict(targetPath, name, conflict, drop, rect);
    }
    let result: { newPath: string } | null;
    try {
      result = await moveOnDisk(coordFs, path, getTree, sourcePath, targetPath, name);
    } catch (e) {
      // the move command refused the name: another folder holds a note of that name, so the dialog asks again
      if (e instanceof synthesis.DuplicateFilenameError) {
        return settleDropConflict(targetPath, name, { filename: e.filename, existingUri: e.existingUri }, drop, rect);
      }
      deps.fail(`Could not move "${twine.basename(sourcePath)}"`, e);
      return null;
    }
    if (!result) return null;
    treeState.resetFocus();
    treeState.clearSelection();
    invalidate();
    return result.newPath;
  }

  /**
   * a drop (a move, or a copy from outside the app) onto a taken name: the shared dialog decides,
   * and every answer but a landing leaves both items where they were. Overwrite deletes the
   * occupant at its exact uri (createOverwrite), whether the target row gave that path or the
   * taken check named the file it found: a delete by name would refuse while the index holds
   * the name twice. When the setting answered Abort, nothing has said why, so the drop's hint
   * flashes at `rect` (the dropped row). `attempted` is the name the drop asked for. Once an
   * Overwrite lands, the occupant's clean tabs show what landed. Resolves with where the item
   * landed, or null
   */
  async function settleDropConflict(
    targetPath: string,
    attempted: string,
    conflict: NameConflict,
    drop: TakenDrop,
    rect?: DOMRect,
  ): Promise<string | null> {
    const choice: NameConflictChoice = await askNameConflict(confirm, conflict);
    if (choice === 'open') {
      await openFile({ path: conflict.existingUri, name: twine.basename(conflict.existingUri) });
    } else if (choice === 'overwrite') {
      // a failed overwrite was already told; nothing lands
      if (!await deps.overwriteOccupant(conflict, { as: 'uri' })) return null;
      // the occupant left the disk: its row leaves its folder, so the landing finds the name free
      const tree: FileSystemNode | null = getTree();
      const folderNode: FileSystemNode | null = tree ? findNodeByPath(tree, twine.dirname(conflict.existingUri)) : null;
      if (folderNode?.children) {
        folderNode.children = folderNode.children.filter((c: FileSystemNode): boolean => c.path !== conflict.existingUri);
      }
      const landed: string | null = await drop.land(attempted);
      if (landed) await deps.replaced(conflict.existingUri, landed);
      return landed;
    } else if (choice === 'alter') {
      const typed: string | null = await confirm.askName({
        title: 'Pick another name',
        message: `"${drop.name}" ${LANDS[drop.action]} "${twine.basename(targetPath)}" under the name you pick.`,
        value: attempted,
        label: NAME_BUTTONS[drop.action],
      });
      if (!typed) return null;
      // a note given a bare name stays a Markdown note, as a rename keeps it (utils.ts isMarkdownRename)
      const bareNote: boolean = drop.note && (twine.getFileExt(typed) === '');
      return drop.land(bareNote ? typed + twine.MD_EXT : typed);
    } else if (confirm.nameConflictDefault?.() === 'abort') {
      treeState.flashRefusedHint(drop.hint, rect);
    }
    return null;
  }

  function cancelMove(): void {
    focusNode.update(f => ({ ...f, isMovingNode: false }));
    invalidate();
  }

  // drop (files from outside the app)

  async function dropFiles(detail: { files: DroppedFile[]; targetPath: string; rect?: DOMRect }): Promise<void> {
    for (const file of detail.files) {
      await copyInto(file, detail.targetPath, file.name, detail.rect);
    }
  }

  /**
   * copy the dropped file into the folder under `name`: synth-core's taken check asks first, so a
   * taken name goes to the shared dialog and nothing is written; a free name lands the bytes
   * through copyToDisk (temp name, then rename into place), and the cold sync folds the copy
   * into the index. Any failure names the file in a toast, and nothing half written stays
   * behind. Resolves with where the copy landed, or null
   */
  async function copyInto(file: DroppedFile, targetPath: string, name: string, rect?: DOMRect): Promise<string | null> {
    const fileTree: FileSystemNode | null = getTree();
    if (!fileTree) return null;
    const drop: TakenDrop = {
      name: file.name,
      note: twine.isMarkdownFile(file.name),
      action: 'Copy',
      hint: NOT_COPIED_TAKEN_HINT,
      land: (picked: string): Promise<string | null> => copyInto(file, targetPath, picked, rect),
    };
    let taken: synthesis.TakenName | null;
    try {
      taken = await deps.takenName(await path.join(targetPath, name));
    } catch (e) {
      deps.fail(`Could not copy "${name}"`, e);
      return null;
    }
    if (taken) {
      // the tree's row says whether a folder holds the name: its dialog offers no Open existing
      const occupant: FileSystemNode | null = findNodeByPath(fileTree, taken.existingUri);
      const folder: boolean = occupant?.type === 'folder';
      const conflict: NameConflict = {
        filename: folder ? twine.basename(taken.existingUri) : taken.filename,
        existingUri: taken.existingUri,
        folder,
      };
      return settleDropConflict(targetPath, name, conflict, drop, rect);
    }
    let result: { newPath: string } | null;
    try {
      const bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
      result = await copyToDisk(deps.rawFs, path, getTree, targetPath, name, bytes);
    } catch (e) {
      deps.fail(`Could not copy "${name}"`, e);
      return null;
    }
    invalidate();
    if (!result) return null;
    // the copy is on disk but unmarked, and the watcher drops its event for a path an Overwrite's
    // delete just marked as the app's own write: the cold sync folds the copy into the index,
    // and its fsChanged bump lists the tree again
    try {
      await deps.syncExternal();
    } catch (e) {
      deps.fail(`Copied "${name}", but could not index it`, e);
    }
    return result.newPath;
  }

  // delete

  /**
   * the delete question, plus a line naming the notes with unsaved edits the delete leaves in
   * their tabs, each once however many deleted paths hold it
   */
  function deleteMessage(paths: string[], what: string): string {
    const question: string = deleteQuestion(deps.delDest(), what);
    const unsaved: Set<string> = new Set(paths.flatMap((p: string): string[] => deps.unsavedAt(p)));
    if (unsaved.size === 0) return question;
    const names: string[] = [...unsaved].map((p: string): string => twine.basename(p));
    return (names.length === 1)
         ? `${question} ${namesList(names)} has unsaved edits, which stay in its tab.`
         : `${question} ${namesList(names)} have unsaved edits, which stay in their tabs.`;
  }

  async function startDeleteNode(detail: { nodePath: string; nodeName: string; nodeType: string }): Promise<void> {
    if (!detail.nodePath || !detail.nodeName) return;
    // the vault root is never deleted from the tree: refused alone, left out of a group
    // (Shift+Arrow from the selected root puts the root path in the group)
    const root: string | undefined = getTree()?.path;
    if (detail.nodePath === root) return;
    const feSelected: Set<string> = new Set([...get(selected)].filter((p: string): boolean => p !== root));

    // if multiple items selected, delete all of them
    if (feSelected.size > 1 && feSelected.has(detail.nodePath)) {
      const count = feSelected.size;
      const doMultiDelete = async (): Promise<void> => {
        const fileTree = getTree();
        if (fileTree) {
          for (const p of feSelected) {
            const node = findNodeByPath(fileTree, p);
            if (node) {
              await performDelete({ path: node.path, name: node.name, type: node.type });
            }
          }
          treeState.clearSelection();
        }
      };
      const choice: string = await confirm.ask({
        type: 'file-delete',
        title: 'Delete',
        message: deleteMessage([...feSelected], `${count} items`),
        actions: [{ label: deleteLabel(deps.delDest()), value: 'delete', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }],
      });
      if (choice === 'delete') await doMultiDelete();
      return;
    }

    // single item delete — folders get a stronger, distinct confirm (contents included)
    const nodeToDelete: { path: string; name: string; type: string } = {
      path: detail.nodePath,
      name: detail.nodeName,
      type: detail.nodeType,
    };
    const isFolder: boolean = nodeToDelete.type === 'folder';
    const choice: string = await confirm.ask({
      type: isFolder ? 'folder-delete' : 'file-delete',
      title: isFolder ? 'Delete folder' : 'Delete',
      message: deleteMessage(
        [nodeToDelete.path],
        isFolder ? `the folder "${nodeToDelete.name}" and all its contents` : `"${nodeToDelete.name}"`,
      ),
      actions: [{ label: deleteLabel(deps.delDest()), value: 'delete', variant: 'danger' }, { label: 'Cancel', value: 'cancel' }],
    });
    if (choice === 'delete') await performDelete(nodeToDelete);
  }

  async function performDelete(nodeToDelete: { path: string; name: string; type: string }): Promise<void> {
    if (!getTree() || !nodeToDelete.path) return;
    try {
      await deleteFromDisk(coordFs, path, getTree, nodeToDelete.path, nodeToDelete.type);
    } catch (e) {
      // the file is still there; nothing downstream may act as if it went
      deps.fail(`Could not delete "${nodeToDelete.name}"`, e);
      return;
    }
    callbacks.ondelete?.({ path: nodeToDelete.path, name: nodeToDelete.name, type: nodeToDelete.type });
    treeState.resetFocus({ type: 'file' });
    invalidate();
  }

  // reveal in the OS file manager

  async function reveal(detail: { nodePath: string; nodeType: string }): Promise<void> {
    const { nodePath } = detail;
    if (!nodePath) return;
    try {
      await revealPath(nodePath);
      callbacks.onreveal?.({ path: nodePath });
    } catch (error) {
      deps.fail(`Could not reveal "${nodePath.split('/').pop()}"`, error);
    }
  }

  return {
    openFile,
    startCreateNode,
    cancelCreateNode,
    confirmCreateNode,
    startRenameNode,
    cancelRenameNode,
    renameNode,
    performMove,
    cancelMove,
    dropFiles,
    startDeleteNode,
    reveal,
  };
}
