/**
 * the core-layer builder (gui/build.ts): compose's opts assembled from app stores. The
 * live accessors (vault path, emptyName toggle, delete setting) and the docs hook glue
 * are pinned here against stub stores. The reload + rescan on a config change is
 * compose's, pinned in synth-core's synth.spec. The cmd the core hands out runs rename
 * and move inside a perf span (ms plus the IPC calls made meanwhile); pinned against a
 * stub catalog and a fake IPC reader
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { writable, get } from 'svelte/store';
import type { Writable } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import { buildComposeOpts, probeCmd } from '$lib/gui/build';
import type { CoreWiring } from '$lib/gui/build';
import type { FileConflict } from '$lib/gui/state';
import { setLogLevel, setPerfMode } from '$lib/system/logger';
import type { LogEntry } from '$lib/system/logger';
import type { IpcCountsReader } from '$lib/system/types';
import { logged } from '../fixtures/logged';

interface StubWiring {
  wiring: CoreWiring;
  settings: Writable<Record<string, unknown>>;
  fsChanged: Writable<number>;
  fileConflicts: Writable<FileConflict[]>;
  documents: Writable<Record<string, { path?: string; mkdn?: string; isDirty?: boolean }>> & {
    syncFromDisk: ReturnType<typeof vi.fn>;
    markDeletedByPath: ReturnType<typeof vi.fn>;
    renameDocument: ReturnType<typeof vi.fn>;
    flushForPlan: ReturnType<typeof vi.fn>;
  };
}

function makeWiring(over: { settings?: Record<string, unknown> } = {}): StubWiring {
  const settings = writable<Record<string, unknown>>(over.settings ?? { path: '/v' });
  const fsChanged = writable(0);
  const fileConflicts = writable<FileConflict[]>([]);
  const documents = Object.assign(
    writable<Record<string, { path?: string; mkdn?: string; isDirty?: boolean }>>({}),
    {
      syncFromDisk: vi.fn(),
      markDeletedByPath: vi.fn(),
      renameDocument: vi.fn(),
      flushForPlan: vi.fn().mockResolvedValue(undefined),
    },
  );
  const multiplex = {
    findNodeWithItem: vi.fn(() => null),
    rmItem: vi.fn(),
  };
  const wiring = {
    documents, multiplex, settings, fsChanged, fileConflicts, onConfig: vi.fn(), onIndex: vi.fn(),
  } as unknown as CoreWiring;
  return { wiring, settings, fsChanged, fileConflicts, documents };
}


describe('buildComposeOpts — compose\'s opts over live stores', () => {

  it('reads the vault path LIVE from settings, empty-string fallback when unset', () => {
    const { wiring, settings } = makeWiring();
    const opts: synthesis.ComposeOpts = buildComposeOpts(wiring);
    expect(opts.getVaultPath()).toBe('/v');
    settings.set({});
    expect(opts.getVaultPath()).toBe('');
  });

  it('threads the emptyNameDefault toggle: untitled vs the :zettel default', () => {
    const { wiring, settings } = makeWiring();
    const opts: synthesis.ComposeOpts = buildComposeOpts(wiring);
    expect(opts.emptyName?.()).toBe(':zettel');
    settings.set({ emptyNameDefault: 'untitled' });
    expect(opts.emptyName?.()).toBe('untitled');
  });

  it('reads the delete setting LIVE: the trash by default, rm once set', () => {
    const { wiring, settings } = makeWiring();
    const opts: synthesis.ComposeOpts = buildComposeOpts(wiring);
    expect(opts.delDest?.()).toBe('trash');
    settings.set({ path: '/v', delDest: 'rm' });
    expect(opts.delDest?.()).toBe('rm');
  });

  it('FAILURE: an unknown delete setting throws rather than guess at a destination', () => {
    const { wiring } = makeWiring({ settings: { path: '/v', delDest: 'shred' } });
    const opts: synthesis.ComposeOpts = buildComposeOpts(wiring);
    expect(() => opts.delDest?.()).toThrow('delete setting: unknown destination "shred"');
  });

  it('a write command flushes the documents store first', () => {
    const { wiring, documents } = makeWiring();
    expect(buildComposeOpts(wiring).flushBuffers).toBe(documents.flushForPlan);
  });

  it('hands the store signals through as the core callbacks', () => {
    const { wiring } = makeWiring();
    const opts: synthesis.ComposeOpts = buildComposeOpts(wiring);
    expect(opts.onConfig).toBe(wiring.onConfig);
    expect(opts.onIndex).toBe(wiring.onIndex);
  });

  it('the tree builds 300 ms after the last tree change, and at most 2 s after the first', () => {
    const { wiring } = makeWiring();
    expect(buildComposeOpts(wiring).treeSettle).toEqual({ quietMs: 300, maxWaitMs: 2000 });
  });

});

describe('hooks — the FileOps hook glue over live stores', () => {

  it('getOpenPaths maps only docs that HAVE a path; isDirty defaults false for unknown ids', () => {
    const { wiring, documents } = makeWiring();
    documents.set({
      d1: { path: '/v/a.md', isDirty: true },
      d2: {},                                   // pathless (never-saved) → excluded
    });
    const deps: synthesis.FileOpsHooks = buildComposeOpts(wiring).hooks!;
    expect([...deps.docs!.getOpenPaths().entries()]).toEqual([['d1', '/v/a.md']]);
    expect(deps.docs!.isDirty('d1')).toBe(true);
    expect(deps.docs!.isDirty('missing')).toBe(false);
  });

  it('getBuffer reads the tab\'s text, saved or not; an unknown id has none', () => {
    const { wiring, documents } = makeWiring();
    documents.set({ d1: { path: '/v/a.md', mkdn: 'unsaved\n', isDirty: true } });
    const deps: synthesis.FileOpsHooks = buildComposeOpts(wiring).hooks!;
    expect(deps.docs!.getBuffer('d1')).toBe('unsaved\n');
    expect(deps.docs!.getBuffer('missing')).toBeUndefined();
  });

  it('bumpFsChanged increments; onConflict appends to the conflicts store', () => {
    const { wiring, fsChanged, fileConflicts } = makeWiring();
    const deps: synthesis.FileOpsHooks = buildComposeOpts(wiring).hooks!;
    deps.bumpFsChanged!();
    expect(get(fsChanged)).toBe(1);
    deps.onConflict!('/v/a.md', 'item-1');
    expect(get(fileConflicts)).toEqual([{ path: '/v/a.md', itemId: 'item-1' }]);
  });

  it('onConflict for a tab already in conflict adds no second entry', () => {
    const { wiring, fileConflicts } = makeWiring();
    const deps: synthesis.FileOpsHooks = buildComposeOpts(wiring).hooks!;
    deps.onConflict!('/v/a.md', 'item-1');
    deps.onConflict!('/v/a.md', 'item-1');
    expect(get(fileConflicts)).toEqual([{ path: '/v/a.md', itemId: 'item-1' }]);
  });

  it('EDGE: onConflict for a second tab on the same file adds its own entry', () => {
    const { wiring, fileConflicts } = makeWiring();
    const deps: synthesis.FileOpsHooks = buildComposeOpts(wiring).hooks!;
    deps.onConflict!('/v/a.md', 'item-1');
    deps.onConflict!('/v/a.md', 'item-2');
    expect(get(fileConflicts)).toEqual([{ path: '/v/a.md', itemId: 'item-1' }, { path: '/v/a.md', itemId: 'item-2' }]);
  });

});

/** a fake IPC counter: the stub commands count into it, and the reader prints what was made since */
interface FakeIpc {
  made: (name: string) => void;
  read: IpcCountsReader;
}

function fakeIpc(): FakeIpc {
  const calls: string[] = [];
  return {
    made: (name: string): void => { calls.push(name); },
    read: (): (() => string) => {
      const start: number = calls.length;
      return (): string => {
        const counts: Map<string, number> = new Map();
        for (const name of calls.slice(start)) counts.set(name, (counts.get(name) ?? 0) + 1);
        const pairs: string[] = [...counts].map(([name, n]: [string, number]): string => `${name}: ${n}`);
        return `ipc {${pairs.join(', ')}}`;
      };
    },
  };
}

/** the probe reads only rename and move; `read` stands for the rest of the catalog */
function stubCmds(rename: ReturnType<typeof vi.fn>, move: ReturnType<typeof vi.fn>): synthesis.kernel.Cmds {
  return { rename, move, read: vi.fn() } as unknown as synthesis.kernel.Cmds;
}

describe('probeCmd: cmd.rename and cmd.move each run inside a perf span', () => {

  beforeEach(() => { setLogLevel('info'); setPerfMode(true); });
  afterEach(() => { setPerfMode(true); });

  it('a rename logs one line with its ms and the IPC calls made during the op, not before', async () => {
    const ipc: FakeIpc = fakeIpc();
    const answer: unknown = { changed: ['/v/b.md'] };
    const rename = vi.fn(async (): Promise<unknown> => {
      ipc.made('rename_path');
      ipc.made('write_text_path');
      ipc.made('write_text_path');
      return answer;
    });
    const probed: synthesis.kernel.Cmds = probeCmd(stubCmds(rename, vi.fn()), ipc.read);
    ipc.made('list_vaults');
    await expect(probed.rename('a', 'b')).resolves.toBe(answer);
    expect(rename).toHaveBeenCalledWith('a', 'b');
    const lines: LogEntry[] = logged('info');
    expect(lines).toHaveLength(1);
    expect(lines[0].tag).toBe('[cmd]');
    expect(String(lines[0].args[0])).toMatch(/^⏱ rename: \d+\.\dms — ipc \{rename_path: 1, write_text_path: 2\}$/);
  });

  it('a move logs one line with its ms and the IPC calls made during the op', async () => {
    const ipc: FakeIpc = fakeIpc();
    const answer: unknown = { moves: [{ from: '/v/a.md', to: '/v/sub/a.md' }], changed: [] };
    const move = vi.fn(async (): Promise<unknown> => { ipc.made('rename_path'); return answer; });
    const probed: synthesis.kernel.Cmds = probeCmd(stubCmds(vi.fn(), move), ipc.read);
    await expect(probed.move('/v/a.md', '/v/sub/a.md')).resolves.toBe(answer);
    expect(move).toHaveBeenCalledWith('/v/a.md', '/v/sub/a.md');
    const lines: LogEntry[] = logged('info');
    expect(lines).toHaveLength(1);
    expect(String(lines[0].args[0])).toMatch(/^⏱ move: \d+\.\dms — ipc \{rename_path: 1\}$/);
  });

  it('every other command passes through as the same function', () => {
    const cmd: synthesis.kernel.Cmds = stubCmds(vi.fn(), vi.fn());
    const probed: synthesis.kernel.Cmds = probeCmd(cmd, fakeIpc().read);
    expect(probed.read).toBe(cmd.read);
    expect(probed.rename).not.toBe(cmd.rename);
    expect(probed.move).not.toBe(cmd.move);
  });

  it('nothing logs with perf mode off', async () => {
    setPerfMode(false);
    const ipc: FakeIpc = fakeIpc();
    const rename = vi.fn(async (): Promise<unknown> => { ipc.made('rename_path'); return { changed: [] }; });
    const probed: synthesis.kernel.Cmds = probeCmd(stubCmds(rename, vi.fn()), ipc.read);
    await probed.rename('a', 'b');
    expect(logged('info')).toHaveLength(0);
    expect(logged('debug')).toHaveLength(0);
  });

  it('a rejected rename still logs its line and rethrows the same error', async () => {
    const ipc: FakeIpc = fakeIpc();
    const refused: Error = new Error('a doc named b already exists');
    const rename = vi.fn(async (): Promise<unknown> => { ipc.made('file_stat'); throw refused; });
    const probed: synthesis.kernel.Cmds = probeCmd(stubCmds(rename, vi.fn()), ipc.read);
    await expect(probed.rename('a', 'b')).rejects.toBe(refused);
    const lines: LogEntry[] = logged('info');
    expect(lines).toHaveLength(1);
    expect(String(lines[0].args[0])).toMatch(/^⏱ rename: \d+\.\dms — ipc \{file_stat: 1\}$/);
  });

});
