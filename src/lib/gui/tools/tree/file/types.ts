export interface FileSystemNode {
  path: string;
  name: string;
  type: 'file' | 'folder';
  children?: FileSystemNode[];
  expanded?: boolean;
  id?: string;
}

/** what the tree emits for a rename: the old address, the new one, and the typed name */
export interface RenameDetail {
  oldPath: string;
  newPath: string;
  newName: string;
  type: 'file' | 'folder';
}

export interface ContextMenuState {
  visible: boolean;
  type: string;
  position: { x: number; y: number };
  nodePath?: string;
  nodeName?: string;
  nodeType?: string;
}

export interface FileTreeFocusNode {
  type: 'file' | 'folder';
  path: string;
  name: string;
  isCreatingNewNode: boolean;
  isRenamingNode: boolean;
  isMovingNode: boolean;
  isDeletingNode: boolean;
  id?: string;
}

/** union of all action details emitted by FileTreeNode and ContextMenu */
export type FileTreeAction =
  | { type: 'openFile'; path: string; name: string; newTab?: boolean }
  | { type: 'startCreateNewFolder' }
  | { type: 'startCreateNewFile' }
  | { type: 'cancelCreateNewFolder'; path: string }
  | { type: 'cancelCreateNewFile'; path: string }
  | { type: 'createNewFile'; path: string; name: string }
  | { type: 'createNewFolder'; path: string; name: string }
  | { type: 'startRenameNode'; nodePath?: string; nodeName?: string; nodeType?: string }
  | { type: 'cancelRenameNode' }
  | { type: 'renameNode'; path: string; newName: string }
  | { type: 'performMove'; sourcePath: string; targetPath: string }
  | { type: 'startDeleteNode'; nodePath: string; nodeName: string; nodeType: string }
  | { type: 'reveal'; nodePath: string; nodeType: string };
