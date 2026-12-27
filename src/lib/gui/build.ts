/**
 * build.ts — the core-layer BUILDERS: createCore (the one Synth instance + tool adapter)
 * and the assembler for synth-core's ComposeOpts over the app's stores. Pure assembly: no instantiation of stores, no context, no lifecycle —
 * that is init.ts's job (the initializer layout calls once). Lives in gui/ because it
 * wires the tool adapter, which holds Svelte components. No singletons, no module-level
 * state
 */

import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

import type {
  DocumentsStore,
  MultiplexStore,
  SettingsStore,
} from '$lib/gui/context';
import { delDestOf } from '$lib/gui/interact/del-dest';
import type { FileConflict } from '$lib/gui/state';
import { createMarkDeleted } from '$lib/gui/state/auto-close';
import type { ToolAdapter } from '$lib/gui/tools/tool-adapter';
import { createToolAdapter } from '$lib/gui/tools/tool-adapter';
import { raiseConflict } from '$lib/gui/tools/editor/conflict';
import { log } from '$lib/system/logger';
import type { IpcCountsReader } from '$lib/system/types';

export interface CoreInstances {
  /** the Synth facade: synth.cmd (compose's commands, rename and move probed) + synth.file (the coordinator) */
  synth: synthesis.Synth;
  toolAdapter: ToolAdapter;
}

/**
 * the one Synth: compose's, with its cmd handed out through `probeCmd`, so rename and
 * move log a perf line with the IPC calls `readIpc` saw while they ran
 */
export function createCore(
  env: synthesis.CoreEnv,
  opts: synthesis.ComposeOpts,
  readIpc: IpcCountsReader,
): CoreInstances {
  const synth: synthesis.Synth = synthesis.compose(env, opts);
  const toolAdapter = createToolAdapter();
  return { synth: { ...synth, cmd: probeCmd(synth.cmd, readIpc) }, toolAdapter };
}

/**
 * `cmd` with rename and move each inside a perf span: the line carries the elapsed ms and
 * the IPC calls made meanwhile, by name (`⏱ rename: 1153.0ms — ipc {write_text_path: 300,
 * rename_path: 1}`), and prints only in perf mode. The call, its answer and its rejection
 * pass through as they are; every other command is compose's own function
 */
export function probeCmd(cmd: kernel.Cmds, readIpc: IpcCountsReader): kernel.Cmds {
  const clog: synthesis.Logger = log.scope('cmd');
  async function spanned<T>(label: string, run: () => Promise<T>): Promise<T> {
    const since: () => string = readIpc();
    const stop: (note?: string) => void = clog.time(label);
    try {
      return await run();
    } finally {
      stop(since());
    }
  }
  return {
    ...cmd,
    rename: (...args: kernel.CmdArgs<'rename'>): Promise<kernel.CmdReturns<'rename'>> =>
      spanned('rename', (): Promise<kernel.CmdReturns<'rename'>> => cmd.rename(...args)),
    move: (...args: kernel.CmdArgs<'move'>): Promise<kernel.CmdReturns<'move'>> =>
      spanned('move', (): Promise<kernel.CmdReturns<'move'>> => cmd.move(...args)),
  };
}

/**
 * a tree-affecting change builds the tree once the changes pause: 300 ms after the last
 * one, and never later than 2 s after the first of a burst
 */
const TREE_SETTLE: synthesis.ComposeOpts['treeSettle'] = { quietMs: 300, maxWaitMs: 2000 };

// wiring builder: the app objects compose's opts are assembled FROM. pure assembly
// (closures over live stores, no instantiation): layout owns the instances, this owns
// the shape.

export interface CoreWiring {
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  settings: SettingsStore;
  fsChanged: Writable<number>;
  fileConflicts: Writable<FileConflict[]>;
  onConfig: synthesis.ComposeOpts['onConfig'];
  onIndex: synthesis.ComposeOpts['onIndex'];
}

/**
 * the app supplies only its own: the settings-driven vault path, the `emptyNameDefault`
 * toggle (`:zettel` | `untitled`), the delete setting, the store signals, the
 * coordinator's UI hooks, and the tree settle window (TREE_SETTLE)
 */
export function buildComposeOpts(w: CoreWiring): synthesis.ComposeOpts {
  const { settings, onConfig, onIndex } = w;
  return {
    getVaultPath: (): string => (((get(settings) as any).path as string) || ''),
    emptyName: (): string => (((get(settings) as any).emptyNameDefault) === 'untitled' ? 'untitled' : ':zettel'),
    flushBuffers: w.documents.flushForPlan,
    hooks: buildFileOpsHooks(w),
    onConfig,
    onIndex,
    delDest: (): synthesis.DelDest => delDestOf(get(settings) as Settings),
    treeSettle: TREE_SETTLE,
  };
}

/** the coordinator's UI hooks over the app's live stores */
function buildFileOpsHooks(w: CoreWiring): synthesis.FileOpsHooks {
  const { documents, multiplex, settings, fsChanged, fileConflicts } = w;

  return {
    docs: {
      getOpenPaths: (): Map<string, string> => {
        const map = new Map<string, string>();
        const docs = get(documents) as Record<string, { path?: string }>;
        for (const [id, doc] of Object.entries(docs)) {
          if (doc.path) map.set(id, doc.path);
        }
        return map;
      },
      syncFromDisk: (id: string, content: string, mtime: number) => documents.syncFromDisk(id, content, mtime),
      // an external-watch delete of an open file: the same step the app's own deletes run
      markDeletedByPath: createMarkDeleted({ documents, multiplex, settings }),
      isDirty: (id: string): boolean => {
        const doc = (get(documents) as Record<string, { isDirty?: boolean }>)[id];
        return doc?.isDirty ?? false;
      },
      getBuffer: (id: string): string | undefined => {
        const doc = (get(documents) as Record<string, { mkdn?: string }>)[id];
        return doc?.mkdn;
      },
      // synth passes the vault filename too; the tab names itself from the path
      renameDocument: (oldPath: string, newPath: string): void => documents.renameDocument(oldPath, newPath),
    },
    bumpFsChanged: () => fsChanged.update((n: number) => n + 1),
    onConflict: (path: string, itemId: string): void => raiseConflict(fileConflicts, path, itemId),
  };
}
// NB: everything core-derived is NOT wired here: compose wires it from the cores, incl
// the reload + rescan on a config file change.
