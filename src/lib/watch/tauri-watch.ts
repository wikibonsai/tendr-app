/**
 * tauriWatch — the Tauri `notify` fulfillment of the WatchBackend port. The Rust side
 * (notify-debouncer-full) debounces + batches + correlates renames, then emits a ready
 * `fs-change` batch; this just starts/stops that watcher and forwards each batch
 */
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';

import type * as synthesis from '@wikibonsai/synth-core';

import { IPC_WATCH_EVENT, counted, countIpc, countedInvoke } from '$lib/host/ipc-count';
import type { InvokeFn } from '$lib/host/ipc-count';
import type { WatchBackend } from '$lib/watch';

// both Tauri bindings count their calls by name, and so does each delivered batch (ipc-count.ts)
const invoke: InvokeFn = countedInvoke(tauriInvoke);
const listen: typeof tauriListen = counted('listen', tauriListen);

export const tauriWatch: WatchBackend = {
  async watch(root: string, cb: (events: synthesis.WatchEvent[]) => void): Promise<() => void> {
    // start the Rust-side watcher
    await invoke('watch_dir', { path: root });

    // the Rust watcher (notify-debouncer-full) emits a debounced BATCH per fs-change
    // (array), already filtered + classified + rename-correlated — forward it straight on.
    const unlisten = await listen<{ type: string; path: string }[]>('fs-change', (event) => {
      countIpc(IPC_WATCH_EVENT);
      cb(event.payload.map((e) => ({ type: e.type as synthesis.WatchEvent['type'], path: e.path })));
    });

    // return cleanup function
    return async () => {
      unlisten();
      await invoke('unwatch_dir');
    };
  },
};
