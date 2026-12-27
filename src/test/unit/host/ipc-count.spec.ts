/**
 * the IPC counter (host/ipc-count.ts): every call from the webview to Rust counts by name
 * at its Tauri binding, so a perf span can report the calls made while it ran. A counted
 * binding changes nothing about the call: same args, same answer, same rejection. The
 * host adapter (tauri-env.ts) routes every imported Tauri function through one counted
 * binding, so no call site counts on its own
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-fs', () => ({
  readDir: vi.fn(),
  mkdir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  exists: vi.fn(),
}));
vi.mock('@tauri-apps/api/path', () => ({ dirname: vi.fn(), basename: vi.fn(), join: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn(), open: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('$lib/watch/tauri-watch', () => ({ tauriWatch: undefined }));

import * as core from '@tauri-apps/api/core';
import * as apiPath from '@tauri-apps/api/path';
import * as pluginFs from '@tauri-apps/plugin-fs';

import {
  countIpc, counted, countedInvoke, formatIpcCounts, ipcCounts, ipcCountsSince,
} from '$lib/host/ipc-count';
import type { InvokeFn, IpcCounts } from '$lib/host/ipc-count';
import { tauriPlatform } from '$lib/host/tauri-env';

describe('host/ipc-count: the counter', () => {

  it('a counted binding counts under its name and forwards the call as made', async () => {
    const join = vi.fn(async (a: string, b: number): Promise<string> => `${a}/${b}`);
    const countedJoin: typeof join = counted('join', join);
    const before: IpcCounts = ipcCounts();
    await expect(countedJoin('vault', 1)).resolves.toBe('vault/1');
    expect(join).toHaveBeenCalledWith('vault', 1);
    expect(ipcCountsSince(before)).toEqual({ join: 1 });
  });

  it('a rejecting binding still counts and rejects with the same error', async () => {
    const exists = vi.fn(async (_path: string): Promise<boolean> => { throw new Error('no fs'); });
    const countedExists: typeof exists = counted('exists', exists);
    const before: IpcCounts = ipcCounts();
    await expect(countedExists('/vault')).rejects.toThrow('no fs');
    expect(ipcCountsSince(before)).toEqual({ exists: 1 });
  });

  it('invoke counts under its Rust command name, with the args passed through as given', async () => {
    const calls: unknown[][] = [];
    const rust: InvokeFn = <T>(...args: Parameters<InvokeFn>): Promise<T> => {
      calls.push(args);
      return Promise.resolve(undefined as T);
    };
    const invoke: InvokeFn = countedInvoke(rust);
    const before: IpcCounts = ipcCounts();
    await invoke('rename_path', { from: '/vault/a.md', to: '/vault/b.md', replace: false });
    await invoke('unwatch_dir');
    await invoke('rename_path', { from: '/vault/b.md', to: '/vault/c.md', replace: false });
    expect(calls).toEqual([
      ['rename_path', { from: '/vault/a.md', to: '/vault/b.md', replace: false }],
      ['unwatch_dir'],
      ['rename_path', { from: '/vault/b.md', to: '/vault/c.md', replace: false }],
    ]);
    expect(ipcCountsSince(before)).toEqual({ rename_path: 2, unwatch_dir: 1 });
  });

  it('the calls since a snapshot leave out everything counted before it', () => {
    countIpc('write_text_path');
    countIpc('write_text_path');
    countIpc('file_stat');
    const before: IpcCounts = ipcCounts();
    countIpc('write_text_path');
    countIpc('join');
    expect(ipcCountsSince(before)).toEqual({ write_text_path: 1, join: 1 });
  });

  it('formatIpcCounts prints the counts as one note, names in first-seen order', () => {
    expect(formatIpcCounts({ write_text_path: 300, rename_path: 1, join: 2 }))
      .toBe('ipc {write_text_path: 300, rename_path: 1, join: 2}');
    expect(formatIpcCounts({})).toBe('ipc {}');
  });

});

describe('host/ipc-count: the host adapter counts at its Tauri bindings', () => {

  it('fs.renameFile counts one rename_path', async () => {
    vi.mocked(core.invoke).mockResolvedValueOnce(undefined);
    const before: IpcCounts = ipcCounts();
    await tauriPlatform.fs.renameFile('/vault/a.md', '/vault/b.md', { replace: false });
    expect(core.invoke).toHaveBeenCalledWith('rename_path', { from: '/vault/a.md', to: '/vault/b.md', replace: false });
    expect(ipcCountsSince(before)).toEqual({ rename_path: 1 });
  });

  it('a shallow fs.readDir counts readDir once and join once per entry', async () => {
    vi.mocked(pluginFs.readDir).mockResolvedValueOnce([
      { name: 'a.md', isDirectory: false, isFile: true, isSymlink: false },
      { name: 'sub', isDirectory: true, isFile: false, isSymlink: false },
    ]);
    vi.mocked(apiPath.join).mockImplementation(async (...parts: string[]): Promise<string> => parts.join('/'));
    const before: IpcCounts = ipcCounts();
    await tauriPlatform.fs.readDir('/vault');
    expect(ipcCountsSince(before)).toEqual({ readDir: 1, join: 2 });
  });

  it('path.dirname and path.basename count under their names', async () => {
    vi.mocked(apiPath.dirname).mockResolvedValueOnce('/vault');
    vi.mocked(apiPath.basename).mockResolvedValueOnce('a.md');
    const before: IpcCounts = ipcCounts();
    await tauriPlatform.path.dirname('/vault/a.md');
    await tauriPlatform.path.basename('/vault/a.md');
    expect(ipcCountsSince(before)).toEqual({ dirname: 1, basename: 1 });
  });

});
