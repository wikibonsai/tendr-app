/**
 * the `FileTree` side of the webview's HTML drop: files dragged in from outside the app
 * (Finder) land as copies in the folder under the pointer. The app's own drags are pointer
 * events (gui/interact/dnd/pointer-drag.ts) and never raise these events; a drag carrying no
 * files (text from the editor) is left to the browser. Tauri's native drag-drop stays off
 * (`dragDropEnabled` false), so the webview gets each File's name and bytes, never a path.
 *
 * The row under the pointer decides the folder (drag.ts rowAt): a folder row is the folder,
 * a file row its folder, no row the vault root. A folder in the drop shows up through
 * `webkitGetAsEntry` and is refused by name; the files beside it still land. The copy itself
 * is a command (`dropFiles`); the drag-over highlight is the tree's `dragOverPath`
 */

import { twine } from '@wikibonsai/synth-core';

import type { FileTreeState } from './state';
import { rowAt } from './drag';

/** a `DataTransferItem` as the drop reads it: a file, or a folder it refuses */
export interface DroppedItem {
  kind: string;
  getAsFile(): File | null;
  webkitGetAsEntry(): { isDirectory: boolean; name: string } | null;
}

/** a `DragEvent` as the drop reads it: the pointer, and what the drag carries */
export interface FileDropEvent {
  clientX: number;
  clientY: number;
  dataTransfer: { types: readonly string[]; items: ArrayLike<DroppedItem>; dropEffect: string } | null;
  preventDefault(): void;
}

/** a `dragleave` as the drop reads it: a leave toward a child of the tree is not a leave */
export interface FileLeaveEvent {
  relatedTarget: EventTarget | null;
  currentTarget: EventTarget | null;
}

export interface FileDropDeps {
  treeState: FileTreeState;
  /** the vault root path: a drop on blank tree space lands here */
  getRootPath: () => string;
  /** copy the dropped files into the folder (a command); `rect` is the dropped row, or the pointer on blank space, where a refused name says why */
  dropFiles: (files: File[], targetPath: string, rect: DOMRect) => void;
  /** tell the user an item was not copied, and why (the toast store's notify) */
  refuse: (title: string, detail: string) => void;
}

export interface FileDrop {
  /** a drag moved over the tree: highlight the folder it would land in, and offer a copy */
  over(event: FileDropEvent): void;
  /** a drag released over the tree: copy its files into the folder under the pointer */
  drop(event: FileDropEvent): void;
  /** the drag left the tree: clear the highlight */
  leave(event: FileLeaveEvent): void;
}

/** the folder a drop lands in: a folder row itself, a file row's folder, no row the vault root */
export function dropFolderFor(row: { path: string; type: string } | null, rootPath: string): string {
  if (!row) return rootPath;
  return row.type === 'folder' ? row.path : twine.dirname(row.path);
}

/** a drag from outside the window carries 'Files'; the editor's text drag does not */
function carriesFiles(event: FileDropEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

export function createFileDrop({ treeState, getRootPath, dropFiles, refuse }: FileDropDeps): FileDrop {
  const { dragOverPath } = treeState;

  return {
    over(event: FileDropEvent): void {
      if (!carriesFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      dragOverPath.set(dropFolderFor(rowAt(event.clientX, event.clientY), getRootPath()));
    },

    drop(event: FileDropEvent): void {
      if (!carriesFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      dragOverPath.set(null);
      const row: { path: string; type: string; rect: DOMRect } | null = rowAt(event.clientX, event.clientY);
      const folder: string = dropFolderFor(row, getRootPath());
      // blank space has no row: the pointer stands in for it
      const rect: DOMRect = row?.rect ?? new DOMRect(event.clientX, event.clientY, 0, 0);
      const files: File[] = [];
      const items: ArrayLike<DroppedItem> = event.dataTransfer.items;
      for (let i: number = 0; i < items.length; i++) {
        const item: DroppedItem = items[i];
        if (item.kind !== 'file') continue;
        const entry: { isDirectory: boolean; name: string } | null = item.webkitGetAsEntry();
        if (entry?.isDirectory) {
          refuse('Folder not copied', `"${entry.name}" is a folder: drop the files inside it instead`);
          continue;
        }
        const file: File | null = item.getAsFile();
        if (!file) {
          refuse('File not copied', `"${entry?.name ?? 'an item in the drop'}" carried no file`);
          continue;
        }
        files.push(file);
      }
      if (files.length > 0) dropFiles(files, folder, rect);
    },

    leave(event: FileLeaveEvent): void {
      const into: EventTarget | null = event.relatedTarget;
      const tree: EventTarget | null = event.currentTarget;
      if (into instanceof Node && tree instanceof Node && tree.contains(into)) return;
      dragOverPath.set(null);
    },
  };
}
