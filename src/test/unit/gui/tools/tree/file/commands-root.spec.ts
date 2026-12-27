/**
 * the vault root in the file tree commands: a rename or a delete never starts on it. The
 * context menu offers neither (ctx-menu.ts); these pin the commands themselves, which the
 * keyboard and a multi-select group also reach (Shift+Arrow from the selected root puts
 * the root path in the group)
 */
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import { get } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import { createFileCommands } from '$lib/gui/tools/tree/file/commands';
import type { FileCommands, FileCommandDeps } from '$lib/gui/tools/tree/file/commands';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileTreeState } from '$lib/gui/tools/tree/file/state';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

const ROOT: string = '/vault';
const NOTE: string = '/vault/notes.md';

interface Rig {
  cmds: FileCommands;
  treeState: FileTreeState;
  removeFile: Mock<(path: string) => Promise<void>>;
  removeDir: Mock<(path: string, opts?: { recursive: boolean }) => Promise<void>>;
  confirmAsk: Mock<() => Promise<string>>;
}

function rig(): Rig {
  const tree: FileSystemNode = {
    path: ROOT,
    name: 'vault',
    type: 'folder',
    expanded: true,
    children: [{ path: NOTE, name: 'notes.md', type: 'file' }],
  };
  const treeState: FileTreeState = createFileTreeState();
  const removeFile: Mock<(path: string) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const removeDir: Mock<(path: string, opts?: { recursive: boolean }) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const confirmAsk: Mock<() => Promise<string>> = vi.fn(async (): Promise<string> => 'delete');
  const deps: FileCommandDeps = {
    coordFs: {
      createDir: async (): Promise<void> => {},
      writeTextFile: async (): Promise<void> => {},
      renameFile: async (): Promise<void> => {},
      removeFile,
      removeDir,
    },
    rawFs: {
      writeBinaryFile: async (): Promise<void> => {},
      renameFile: async (): Promise<void> => {},
      removeFile: async (): Promise<void> => {},
      exists: async (): Promise<boolean> => false,
    },
    takenName: async (): Promise<null> => null,
    syncExternal: async (): Promise<number> => 0,
    path: {
      join: async (...parts: string[]): Promise<string> => parts.join('/'),
      dirname: async (p: string): Promise<string> => p.split('/').slice(0, -1).join('/'),
    },
    createDoc: async (): Promise<null> => null,
    read: async (): Promise<{ content: string }> => ({ content: '' }),
    reveal: async (): Promise<void> => {},
    confirm: { ask: confirmAsk, askName: async (): Promise<string | null> => null },
    delDest: (): synthesis.DelDest => 'trash',
    unsavedAt: (): string[] => [],
    overwriteOccupant: async (): Promise<boolean> => true,
    replaced: async (): Promise<void> => undefined,
    fail: vi.fn(),
    treeState,
    getTree: (): FileSystemNode => tree,
    invalidate: (): void => {},
    genId: (): string => 'fe-test',
    callbacks: {},
  };
  return { cmds: createFileCommands(deps), treeState, removeFile, removeDir, confirmAsk };
}

describe('the vault root in the file tree commands', () => {

  it('error: a rename with the root as the cursor opens no rename input', () => {
    const r: Rig = rig();
    r.treeState.cursorTo({ path: ROOT, name: 'vault', type: 'folder' });
    r.cmds.startRenameNode();
    expect(get(r.treeState.focusNode).isRenamingNode).toBe(false);
  });

  it('error: a delete of the root asks nothing and removes nothing', async () => {
    const r: Rig = rig();
    await r.cmds.startDeleteNode({ nodePath: ROOT, nodeName: 'vault', nodeType: 'folder' });
    expect(r.confirmAsk).not.toHaveBeenCalled();
    expect(r.removeDir).not.toHaveBeenCalled();
    expect(r.removeFile).not.toHaveBeenCalled();
  });

  it('edge case: a group delete skips the root in the group and deletes the rest', async () => {
    const r: Rig = rig();
    r.treeState.selected.set(new Set([ROOT, NOTE]));
    await r.cmds.startDeleteNode({ nodePath: NOTE, nodeName: 'notes.md', nodeType: 'file' });
    expect(r.removeDir).not.toHaveBeenCalled();
    expect(r.removeFile).toHaveBeenCalledTimes(1);
    expect(r.removeFile).toHaveBeenCalledWith(NOTE);
  });

});
