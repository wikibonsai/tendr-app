/**
 * file Tree async operations.
 *
 * Extracted from FileTree.svelte for clarity and testability.
 * These functions perform filesystem operations and update the tree model. A listing that
 * lands during a disk write replaces the live tree (FileTree.svelte assigns a new root), so
 * each edit resolves its nodes through `getTree` once the write is done, and a folder the
 * live tree no longer holds gets no row (the next listing shows it)
 */

import type { FileSystemNode } from './types';
import { findChildByName, findNodeByPath, sortChildren, updateNodePaths } from './utils';

export interface FsAdapter {
  createDir(path: string, opts?: { recursive: boolean }): Promise<void>;
  writeTextFile(path: string, content: string): Promise<void>;
  /** a tree move never replaces: the coordinated adapter routes it through the move command */
  renameFile(oldPath: string, newPath: string, opts: { replace: boolean }): Promise<void>;
  removeFile(path: string): Promise<void>;
  removeDir(path: string, opts?: { recursive: boolean }): Promise<void>;
}

export interface PathAdapter {
  join(...parts: string[]): Promise<string>;
  dirname(path: string): Promise<string>;
}

/**
 * the platform's guarded fs, raw: a dropped file's bytes land through it as bytes, outside the
 * coordinated write funnel (the commands fold the copy into the index afterwards)
 */
export interface CopyFs {
  writeBinaryFile(path: string, contents: Uint8Array): Promise<void>;
  renameFile(oldPath: string, newPath: string, opts: { replace: boolean }): Promise<void>;
  removeFile(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

/** the FileOps subset the coordinated adapter routes file creates through */
export interface FileOpsSubset {
  create(path: string, opts?: { content?: string }): Promise<void>;
}

/** the tree's commands: they take addresses, so they reach files the index has no name for */
export interface TreeCmd {
  move(from: string, to: string): Promise<unknown>;
  delete(target: string, opts: { as: 'uri'; recursive?: boolean }): Promise<unknown>;
}

/**
 * build an FsAdapter whose vault mutations route through FileOps and the commands
 * (marked writes → the watcher skips them, index stays in sync). Pass this to
 * createOnDisk / deleteFromDisk / moveOnDisk so their disk mutations don't bypass them.
 * createDir stays raw (an empty dir is not indexed). renameFile routes through cmd.move
 * (the command flushes unsaved buffers first, and a note's new basename ripples its
 * links); removeFile and removeDir route through cmd.delete
 * by uri, a folder with recursive
 */
export function coordFsAdapter(rawFs: FsAdapter, fileOps: FileOpsSubset, cmd: TreeCmd): FsAdapter {
  return {
    createDir: (p, opts) => rawFs.createDir(p, opts),          // an empty dir: raw
    // a folder goes as one item, with everything under it, to where the delete setting says
    removeDir: async (p) => { await cmd.delete(p, { as: 'uri', recursive: true }); },
    writeTextFile: (p, c) => fileOps.create(p, { content: c }),   // new file → create (marks + index add)
    removeFile: async (p) => { await cmd.delete(p, { as: 'uri' }); },
    renameFile: async (o, n) => { await cmd.move(o, n); },     // move → the move command
  };
}

/**
 * create a new file or folder on disk and add it to the live tree. Rejects with the original
 * error when the disk refuses (a taken name is a DuplicateFilenameError); the new node
 * never enters the tree then (the caller tells the user)
 */
export async function createOnDisk(
  fs: FsAdapter,
  path: PathAdapter,
  getTree: () => FileSystemNode | null,
  parentPath: string,
  nodeName: string,
  nodeType: 'file' | 'folder',
  focusId?: string,
  /**
   * doctype-aware create (fileOps.createDoc): a NEW `.md` file whose name resolves to a
   * doctype (by prefix, e.g. `i.foo`) is scaffolded in place at the chosen folder instead
   * of written empty. Returns null when no doctype matches → plain empty file (unchanged).
   * The user's folder is authoritative here (parentDir), so nothing relocates
   */
  createDoc?: (name: string, opts?: { parentDir?: string }) => Promise<{ path: string; filename: string } | null>,
): Promise<{ absPath: string } | null> {
  const fileTree: FileSystemNode | null = getTree();
  const parentNode: FileSystemNode | null = fileTree ? findNodeByPath(fileTree, parentPath) : null;
  if (!parentNode) return null;

  // remove the temporary placeholder node
  if (parentNode.children && focusId) {
    parentNode.children = parentNode.children.filter(c => c.id !== focusId);
  }

  let absPath = await path.join(parentPath, nodeName);
  let displayName = nodeName;

  if (nodeType === 'folder') {
    await fs.createDir(absPath, { recursive: true });
  } else {
    // .md files try the doctype-aware create first (scaffold in the chosen folder);
    // everything else — and any name with no doctype match — writes an empty file.
    const isMd: boolean = /\.md$/i.test(nodeName);
    const made = (createDoc && isMd)
               ? await createDoc(nodeName.replace(/\.md$/i, ''), { parentDir: parentPath })
               : null;
    if (made) {
      absPath = made.path;
      displayName = made.filename + '.md';
    } else {
      await fs.writeTextFile(absPath, '');
    }
  }

  // the row joins the folder as the live tree holds it now, once
  const live: FileSystemNode | null = getTree();
  const folder: FileSystemNode | null = live ? findNodeByPath(live, parentPath) : null;
  if (folder) {
    if (!folder.children) folder.children = [];
    if (!folder.children.some((c: FileSystemNode): boolean => c.path === absPath)) {
      folder.children.push({
        path: absPath,
        name: displayName,
        type: nodeType,
        children: nodeType === 'folder' ? [] : undefined,
        expanded: nodeType === 'folder',
      });
      sortChildren(folder.children);
    }
  }

  return { absPath };
}

/**
 * move a file or folder to a new parent directory, under `name` when given (one move: the
 * move command ripples a note's new name), and move its row within the live tree. Null when
 * the move changes nothing or the folder holds the name; rejects with the original error
 * when the disk refuses, leaving the tree untouched
 */
export async function moveOnDisk(
  fs: FsAdapter,
  path: PathAdapter,
  getTree: () => FileSystemNode | null,
  sourcePath: string,
  targetPath: string,
  name?: string,
): Promise<{ newPath: string } | null> {
  const fileTree: FileSystemNode | null = getTree();
  if (!fileTree) return null;
  const sourceNode: FileSystemNode | null = findNodeByPath(fileTree, sourcePath);
  const targetNode: FileSystemNode | null = findNodeByPath(fileTree, targetPath);
  if (!sourceNode || !targetNode) return null;

  const currentParent = await path.dirname(sourcePath);
  if (targetPath === sourcePath || targetPath === currentParent) {
    return null;
  }

  // no name given: the item keeps its own
  const newName: string = name ?? sourceNode.name;
  if (findChildByName(fileTree, targetPath, newName)) {
    return null;
  }

  const newPath = await path.join(targetPath, newName);
  await fs.renameFile(sourcePath, newPath, { replace: false });

  // the row moves as the live tree holds it now: a tree that already lists the move has no
  // row at the old path, so nothing moves twice
  const live: FileSystemNode | null = getTree();
  const row: FileSystemNode | null = live ? findNodeByPath(live, sourcePath) : null;
  const folder: FileSystemNode | null = live ? findNodeByPath(live, targetPath) : null;
  if (live && row && folder) {
    // remove from old parent
    const oldParentNode: FileSystemNode | null = findNodeByPath(live, currentParent);
    if (oldParentNode?.children) {
      oldParentNode.children = oldParentNode.children.filter(c => c.path !== sourcePath);
    }

    // add to new parent
    if (!folder.children) folder.children = [];
    row.name = newName;
    updateNodePaths(row, newPath);
    folder.children.push(row);
    sortChildren(folder.children);
    folder.expanded = true;
  }

  return { newPath };
}

/**
 * land dropped bytes under `name` in the folder at `targetPath`, whole or not at all: the
 * bytes go to a hidden temp sibling (a dot name, so the vault scope keeps the watcher off
 * it), then rename into place without replacing, so a failed write leaves nothing under the
 * real name. The row joins the live tree and the folder opens. Null when the folder is not
 * in the tree; rejects with the original error when the disk refuses, after removing the
 * temp file (a temp file that cannot be removed is named in the error)
 */
export async function copyToDisk(
  fs: CopyFs,
  path: PathAdapter,
  getTree: () => FileSystemNode | null,
  targetPath: string,
  name: string,
  bytes: Uint8Array,
): Promise<{ newPath: string } | null> {
  const fileTree: FileSystemNode | null = getTree();
  if (!fileTree || !findNodeByPath(fileTree, targetPath)) return null;

  const newPath: string = await path.join(targetPath, name);
  const temp: string = await path.join(targetPath, `.${name}.${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeBinaryFile(temp, bytes);
    await fs.renameFile(temp, newPath, { replace: false });
  } catch (err: unknown) {
    try {
      if (await fs.exists(temp)) await fs.removeFile(temp);
    } catch (cleanupErr: unknown) {
      const message: string = err instanceof Error ? err.message : String(err);
      const cleanupMessage: string = cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr);
      throw new Error(`${message}; the temp file ${temp} could not be removed: ${cleanupMessage}`, { cause: err });
    }
    throw err;
  }

  // the row joins the folder as the live tree holds it now, once
  const live: FileSystemNode | null = getTree();
  const folder: FileSystemNode | null = live ? findNodeByPath(live, targetPath) : null;
  if (folder) {
    if (!folder.children) folder.children = [];
    if (!folder.children.some((c: FileSystemNode): boolean => c.path === newPath)) {
      folder.children.push({ path: newPath, name, type: 'file' });
      sortChildren(folder.children);
    }
    folder.expanded = true;
  }

  return { newPath };
}

/**
 * delete a file or folder from disk and remove its row from the live tree. Rejects with the
 * original error when the disk refuses; the tree is untouched then (the caller tells the user)
 */
export async function deleteFromDisk(
  fs: FsAdapter,
  path: PathAdapter,
  getTree: () => FileSystemNode | null,
  nodePath: string,
  nodeType: string,
): Promise<void> {
  // a folder is ONE op (the delete command lists it, cleans the index in one batch and
  // notifies once): file by file, each notify raced the tree refresh and the folder lingered
  if (nodeType === 'file') await fs.removeFile(nodePath);
  else await fs.removeDir(nodePath, { recursive: true });

  // the row leaves the folder as the live tree holds it now; a tree that no longer holds the
  // folder has no row to remove
  const parentPath: string = await path.dirname(nodePath);
  const live: FileSystemNode | null = getTree();
  const parentNode: FileSystemNode | null = live ? findNodeByPath(live, parentPath) : null;
  if (parentNode?.children) {
    parentNode.children = parentNode.children.filter(c => c.path !== nodePath);
  }
}
