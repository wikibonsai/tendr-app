/**
 * watch/ — the file-watch SUBSCRIPTION: the port the app subscribes through and the
 * per-platform watcher impls that fulfill it. This is an app/host concern (the domain
 * never subscribes; the cli is one-shot and never watches). The EVENT the domain reacts
 * to (`WatchEvent`) is synth-core's
 */
import type * as synthesis from '@wikibonsai/synth-core';


/**
 * the file-watch port: subscribe to a root, get `WatchEvent[]` batches, unsubscribe;
 * the host's watcher fulfills it (Tauri `notify` in the app, see tauri-watch.ts)
 */
export interface WatchBackend {
  watch(root: string, cb: (events: synthesis.WatchEvent[]) => void): Promise<() => void>;
}
