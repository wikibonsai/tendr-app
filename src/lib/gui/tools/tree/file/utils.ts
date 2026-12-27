/**
 * pure utility functions for file tree tree operations.
 * Extracted for testability — no Svelte or Tauri dependencies.
 */

import { trug, twine } from '@wikibonsai/synth-core';

import type { FileSystemNode } from './types';

/**
 * how a tree row sits against the vault: in it, kept out by `[vault]` config (`excluded`),
 * or kept out whatever the config says (`hidden`: `.tendr`)
 */
export type VaultStatus = 'in' | 'excluded' | 'hidden';

export function vaultStatus(path: string, scope: trug.VaultScope, root: string): VaultStatus {
  if (trug.inVault(path, scope, root)) return 'in';
  return trug.inVault(path, { include: [], exclude: [] }, root) ? 'excluded' : 'hidden';
}

/**
 * the folder a newly-created node lands in: the SELECTED location — the focused folder, or
 * a focused file's folder. Falls back to the vault root when nothing is focused (or the root
 * itself is selected). Selecting the vault root is what makes root-create easy: click the
 * tree's root name to focus it, then create
 */
export function resolveCreateParentPath(
  rootPath: string,
  focusPath: string,
  focusType: string,
): string {
  if (!focusPath) return rootPath;
  return focusType === 'file' ? twine.dirname(focusPath) : focusPath;
}

/**
 * whether a file-tree rename should take the MARKDOWN path (wikilink-sync rename, which
 * ripples `[[links]]`) vs the plain disk rename. A markdown file kept markdown (renamed to
 * a bare name or another markdown extension) syncs; a rename that CHANGES the type — md ->
 * .toml/.yaml/etc., or any non-markdown source — must NOT: the sync rename is markdown-only
 * and would force `.md` back, so the file type stubbornly reverts. Route those to the plain
 * rename, which preserves the new extension
 */
export function isMarkdownRename(oldPath: string, newName: string): boolean {
  if (!oldPath.endsWith('.md')) return false;      // non-markdown source: never the md path
  const ext: string = twine.getFileExt(newName);         // '' when the new name carries no extension
  return ext === '' || twine.isMarkdownFile(newName);    // bare name or a markdown ext -> stays markdown
}


/**
 * if a rename changes the file's TYPE, return the {from, to} labels for a confirm
 * prompt; otherwise null. A bare new name (no extension) counts as Markdown (the vault
 * default), so `note.md` → `note` is NOT a type change (mirrors isMarkdownRename)
 */
export function fileTypeChange(oldPath: string, newName: string): { from: string; to: string } | null {
  const from: string = twine.fileTypeLabel(twine.getFileExt(oldPath));
  const to: string = twine.fileTypeLabel(twine.getFileExt(newName));
  return from === to ? null : { from, to };
}

/**
 * Sort children: folders first, then files, case-insensitive alphabetical within each group.
 * Sorts in-place and returns the array.
 */
export function sortChildren(children: FileSystemNode[]): FileSystemNode[] {
  return children.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

/**
 * Find a node in the tree by its path. Returns null if not found.
 */
export function findNodeByPath(node: FileSystemNode, path: string): FileSystemNode | null {
  if (node.path === path) {
    return node;
  }
  if (node.children) {
    for (const child of node.children) {
      const found = findNodeByPath(child, path);
      if (found) return found;
    }
  }
  return null;
}

/** the item named `name` directly under the folder at `folderPath`; null when the folder has none (or is not in the tree) */
export function findChildByName(tree: FileSystemNode, folderPath: string, name: string): FileSystemNode | null {
  const folder: FileSystemNode | null = findNodeByPath(tree, folderPath);
  return folder?.children?.find((child: FileSystemNode): boolean => child.name === name) ?? null;
}

/**
 * Recursively filter a tree to nodes whose names match the query (case-insensitive).
 * Folders are kept if they or any descendant match. Matched folders are auto-expanded.
 */
export function filterTree(node: FileSystemNode | null, query: string): FileSystemNode | null {
  if (!node) return null;
  const nameMatches: boolean = node.name.toLowerCase().includes(query);
  if (node.type === 'file') {
    return nameMatches ? { ...node } : null;
  }
  const filteredChildren = (node.children || [])
    .map(child => filterTree(child, query))
    .filter(Boolean) as FileSystemNode[];
  if (nameMatches || filteredChildren.length > 0) {
    return { ...node, children: filteredChildren, expanded: true };
  }
  return null;
}

/**
 * Flatten a tree into an ordered list of visible nodes (expanded folders' children are included).
 * Skips the root node itself — only returns its visible descendants.
 */
export function treeToList(node: FileSystemNode | null): FileSystemNode[] {
  if (!node) return [];
  const result: FileSystemNode[] = [];
  if (node.children) {
    for (const child of node.children) {
      result.push(child);
      if (child.type === 'folder' && child.expanded && child.children) {
        result.push(...treeToList(child));
      }
    }
  }
  return result;
}

/**
 * a flat directory entry, as tauri-v2 plugin-fs / `list_dir_entries` give it: an absolute
 * `path`, its leaf `name`, and whether it is a directory (the path carries the hierarchy)
 */
export interface FileEntryLike {
  path: string;
  name: string;
  isFolder: boolean;
}

/**
 * build a sorted FileSystemNode tree from a FLAT entry list, nesting by path
 * (each entry's parent is its path's dirname). Entry order is irrelevant.
 * A gate prunes every entry it keeps out of the vault, and a pruned folder
 * takes its whole subtree with it (no orphaned descendants); no gate keeps every entry
 */
export function listToTree(
  entries: FileEntryLike[],
  gate: trug.VaultGate | null = null,
): FileSystemNode[] {
  // one node per entry, indexed by path, so linking is order-independent
  const nodeByPath: Map<string, FileSystemNode> = new Map();
  for (const entry of entries) {
    const node: FileSystemNode = {
      path: entry.path,
      name: entry.name,
      type: entry.isFolder ? 'folder' : 'file',
      expanded: false,
    };
    if (entry.isFolder) node.children = [];
    nodeByPath.set(entry.path, node);
  }
  // link each node under its parent (by dirname); a missing parent (the root
  // itself) makes the node top-level
  const roots: FileSystemNode[] = [];
  for (const entry of entries) {
    const node: FileSystemNode = nodeByPath.get(entry.path) as FileSystemNode;
    const parent: FileSystemNode | undefined = nodeByPath.get(twine.dirname(entry.path));
    if (parent && parent.children) parent.children.push(node);
    else roots.push(node);
  }
  // prune what the gate keeps out, then sort each level (folders first, alphabetical)
  const keeps = (node: FileSystemNode): boolean =>
    !gate || (node.type === 'folder' ? gate.folder(node.path) : gate.file(node.path));
  const prune = (nodes: FileSystemNode[]): FileSystemNode[] => {
    const kept: FileSystemNode[] = [];
    for (const node of nodes) {
      if (!keeps(node)) continue;
      if (node.children) node.children = prune(node.children);
      kept.push(node);
    }
    return sortChildren(kept);
  };
  return prune(roots);
}

/**
 * Generate a unique name among siblings. Appends a counter if the name already exists.
 * For names with extensions (e.g. 'untitled.md'), the counter goes before the extension.
 * For names without extensions (e.g. 'New Folder'), the counter is appended with a space.
 */
export function generateUniqueName(baseName: string, siblings: FileSystemNode[]): string {
  let name: string = baseName;
  let counter: number = 1;
  const hasExtension: boolean = baseName.includes('.');
  while (siblings.some(child => child.name === name)) {
    if (hasExtension) {
      const parts: string[] = baseName.split('.');
      const ext: string | undefined = parts.pop();
      name = `${parts.join('.')}${counter}.${ext}`;
    } else {
      name = `${baseName} ${counter}`;
    }
    counter++;
  }
  return name;
}

/**
 * Expand all ancestor folders of a target path in the tree.
 * Returns true if the path was found (and ancestors expanded), false otherwise.
 */
export function expandToPath(node: FileSystemNode, targetPath: string): boolean {
  if (node.path === targetPath) return true;
  if (node.children) {
    for (const child of node.children) {
      if (targetPath.startsWith(child.path + '/') || targetPath === child.path) {
        if (expandToPath(child, targetPath)) {
          node.expanded = true;
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Recursively update a node and all its descendants' paths after a move.
 */
export function updateNodePaths(node: FileSystemNode, newPath: string): void {
  node.path = newPath;
  if (node.children) {
    for (const child of node.children) {
      const childPath: string = newPath + '/' + child.name;
      updateNodePaths(child, childPath);
    }
  }
}

// expansion state — pure tree walks used to persist/restore + bulk-toggle which
// folders are open. The component wraps these with its reactivity kick (invalidate).

/** collect the paths of every expanded folder in the tree (for view-state persistence) */
export function collectExpandedPaths(node: FileSystemNode | null): Set<string> {
  const paths: Set<string> = new Set();
  if (!node) return paths;
  if (node.type === 'folder' && node.expanded) {
    paths.add(node.path);
  }
  if (node.children) {
    for (const child of node.children) {
      for (const p of collectExpandedPaths(child)) {
        paths.add(p);
      }
    }
  }
  return paths;
}

/** restore each folder's expanded flag from a saved set of expanded paths */
export function restoreExpanded(node: FileSystemNode, expandedPaths: Set<string>): void {
  if (node.type === 'folder') {
    node.expanded = expandedPaths.has(node.path);
  }
  if (node.children) {
    for (const child of node.children) {
      restoreExpanded(child, expandedPaths);
    }
  }
}

/** set the expanded flag on every folder in the subtree (expand-all / collapse-all) */
export function setAllFoldersExpanded(node: FileSystemNode, expanded: boolean): void {
  if (node.type === 'folder') node.expanded = expanded;
  if (node.children) {
    for (const child of node.children) setAllFoldersExpanded(child, expanded);
  }
}
