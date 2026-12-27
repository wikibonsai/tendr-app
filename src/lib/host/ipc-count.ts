/**
 * the IPC counter: every call from the webview to Rust counts by name at its Tauri
 * binding (tauri-env.ts, watch/tauri-watch.ts), and so does every batch the Rust watcher
 * delivers, so a perf span can report the calls made while it ran. Counting is always on
 * and costs one Map increment per call; reading and printing the counts is the perf
 * mode's job. A counted binding changes nothing about the call: the args pass through as
 * given, and the answer or the rejection comes back as is
 *
 * Usage:
 *   const invoke: InvokeFn = countedInvoke(tauriInvoke);        // counts the command name
 *   const tauriJoin: typeof pathJoin = counted('join', pathJoin); // counts 'join'
 *   const before: IpcCounts = ipcCounts(); …; formatIpcCounts(ipcCountsSince(before))
 *   const since: () => string = ipcCountsReader(); …; stop(since()); // the core's span
 */

import type { InvokeArgs, InvokeOptions } from '@tauri-apps/api/core';

import type { IpcCountsReader } from '$lib/system/types';

/** calls by name: the Rust command name for invoke, the function name for a plugin call */
export type IpcCounts = Record<string, number>;

/** the invoke binding's shape, generic over the answer */
export type InvokeFn = <T>(cmd: string, args?: InvokeArgs, options?: InvokeOptions) => Promise<T>;

/** the name one fs-change batch from the Rust watcher counts under */
export const IPC_WATCH_EVENT: string = 'watch:event';

const counts: Map<string, number> = new Map();

/** count one call under `name` */
export function countIpc(name: string): void {
  counts.set(name, (counts.get(name) ?? 0) + 1);
}

/** a Tauri binding whose every call counts under `name`; the call itself passes through as made */
export function counted<F extends (...args: any[]) => any>(name: string, fn: F): F {
  const counting = (...args: Parameters<F>): ReturnType<F> => {
    countIpc(name);
    return fn(...args);
  };
  return counting as F;
}

/** the invoke binding, each call counted under its Rust command name */
export function countedInvoke(invoke: InvokeFn): InvokeFn {
  return <T>(...args: Parameters<InvokeFn>): Promise<T> => {
    countIpc(args[0]);
    return invoke<T>(...args);
  };
}

/** the counts so far, by name in first-seen order */
export function ipcCounts(): IpcCounts {
  return Object.fromEntries(counts);
}

/** the calls made since `before` was taken: a span's own counts */
export function ipcCountsSince(before: IpcCounts): IpcCounts {
  const since: IpcCounts = {};
  for (const [name, count] of counts) {
    const made: number = count - (before[name] ?? 0);
    if (made > 0) since[name] = made;
  }
  return since;
}

/** the counts as one perf note: `ipc {write_text_path: 300, rename_path: 1}` */
export function formatIpcCounts(made: IpcCounts): string {
  const pairs: string = Object.entries(made)
                              .map(([name, count]: [string, number]): string => `${name}: ${count}`)
                              .join(', ');
  return `ipc {${pairs}}`;
}

/** the counter as the core reads it: mark the start of an op, then print the calls made since */
export const ipcCountsReader: IpcCountsReader = (): (() => string) => {
  const before: IpcCounts = ipcCounts();
  return (): string => formatIpcCounts(ipcCountsSince(before));
};
