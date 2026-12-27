/**
 * createDeferred — mirror a source store but lag it by one idle tick.
 *
 * Heavy contextual panes (Context / Outline / Knowtree / Graph / FileTree) key their
 * recompute on the active file. When that changes on a nav, reading the source directly
 * makes them ALL recompute synchronously inside the same frame as the editor swap — the
 * ~100ms fan-out that makes navigation feel slow (see the multiplex-nav profiling).
 *
 * Routing those panes through a deferred mirror moves their recompute OFF the nav's
 * blocking frame: the editor + breadcrumbs + tab bar update immediately from the source;
 * the panes update on the next idle callback, a frame later. Same total work, but the
 * felt latency collapses to the editor-only cost.
 *
 * Rapid source changes COALESCE — a pending deferral is cancelled and rescheduled — so
 * arrow-key-navigating through ten tabs recomputes the panes once, at the destination,
 * not once per tab.
 *
 * Uses requestIdleCallback where available; falls back to setTimeout (older WebKit and
 * the jsdom test env). `typeof` guards keep this SSR/Node-safe (no ReferenceError)
 */

import { writable, type Readable } from 'svelte/store';

const scheduleIdle: (cb: () => void) => number = typeof requestIdleCallback === 'function'
                                               ? (cb) => requestIdleCallback(cb, { timeout: 100 })
                                               : (cb) => setTimeout(cb, 0) as unknown as number;

const cancelIdle: (handle: number) => void = typeof cancelIdleCallback === 'function'
                                           ? (handle) => cancelIdleCallback(handle)
                                           : (handle) => clearTimeout(handle);

export function createDeferred<T>(source: Readable<T>, initial: T): Readable<T> {
  let handle: number | null = null;
  // The start/stop notifier means the single source subscription only lives while some
  // pane is actually subscribed — no dangling work, and clean teardown of any pending
  // idle callback when the last subscriber leaves.
  const out = writable<T>(initial, (set) => {
    const unsub = source.subscribe((value: T) => {
      if (handle !== null) cancelIdle(handle);
      handle = scheduleIdle(() => { handle = null; set(value); });
    });
    return () => {
      unsub();
      if (handle !== null) { cancelIdle(handle); handle = null; }
    };
  });
  return { subscribe: out.subscribe };
}
