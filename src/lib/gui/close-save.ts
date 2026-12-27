/**
 * app-close save sequence — the GUARANTEED quit path.
 *
 * On window close, dirty editor buffers must reach disk FIRST (documents owns the
 * autosave timer — an unflushed ~2s edit would otherwise be lost), THEN the app
 * snapshot (settings / workspace / documents.json) persists. Both are async IPC
 * writes, so the whole thing is time-boxed: a hung write can't pin the window open
 * past `timeoutMs`.
 *
 * Called from the window's close request (the platform's WindowAdapter), which CAN await.
 * `beforeunload` cannot await async writes, so it carries no flush; this is the single real close path.
 * The app menu's Quit item (src-tauri/src/app_menu.rs) closes the window the same way,
 * so it lands here too.
 * The handler lives at the +layout composition root (mounted for EVERY route), so it
 * always flushes buffers — including quit-from-zen. Routes register their own snapshot
 * savers via `onBeforeClose` (the multiplex page registers its settings/workspace/docs
 * snapshot; zen registers nothing → buffers still flush)
 */
import { log } from '$lib/system/logger';
import type { CloseRequest, WindowAdapter } from '$lib/system/types';

export interface CloseSaveDeps {
  /** write every dirty editor buffer to disk (documents.flushAll) */
  flushBuffers: () => Promise<void>;
  /** persist the app snapshot (settings + workspace + documents.json) */
  saveSnapshot: () => Promise<void>;
  /** upper bound (ms) before close proceeds regardless — default 1500 */
  timeoutMs?: number;
}

export async function closeSave(deps: CloseSaveDeps): Promise<void> {
  const work: Promise<void> = (async (): Promise<void> => {
    await deps.flushBuffers();
    await deps.saveSnapshot();
  })();
  const timeout: Promise<void> = new Promise<void>((resolve) =>
    setTimeout(resolve, deps.timeoutMs ?? 1500));
  await Promise.race([work, timeout]);
}

// close-saver registry

/**
 * routes register a snapshot saver run at app close. The layout's close handler
 * runs the always-on buffer flush (documents.flushAll) directly, then `runClosers`
 * for whatever routes are mounted (multiplex registers its snapshot; zen doesn't).
 * Mirrors tool-state's flushers Set
 */
const closers: Set<() => Promise<void>> = new Set();

/** register a saver to run on app close; returns the unregister fn (call in onDestroy) */
export function onBeforeClose(saver: () => Promise<void>): () => void {
  closers.add(saver);
  return (): void => { closers.delete(saver); };
}

/** run every registered saver (concurrently) */
export async function runClosers(): Promise<void> {
  await Promise.all([...closers].map((c) => c()));
}

// the window hook

/**
 * wire the close sequence to the app window's close request. The composition-root mount
 * (+layout onMount, which passes the platform's window) runs it on EVERY route,
 * including quit-from-zen, which +page's handler couldn't reach. Always flushes dirty
 * editor buffers, then the registered closers. onCloseRequested can await (beforeunload
 * can't); time-boxed inside closeSave. Returns the cleanup fn for onMount
 */
export function mountCloseGuard(appWindow: WindowAdapter, flushBuffers: () => Promise<void>): () => void {
  let done: boolean = false;
  let unlisten: (() => void) | null = null;
  const clog = log.scope('close');
  (async (): Promise<void> => {
    try {
      unlisten = await appWindow.onCloseRequested(async (request: CloseRequest): Promise<void> => {
        if (done) return;
        done = true;
        request.preventDefault();        // hold the window open until buffers + snapshot flush
        try {
          await closeSave({ flushBuffers, saveSnapshot: runClosers });
        } finally {
          // destroy() force-closes with NO re-emitted closeRequested — close() re-runs this
          // handler, and that re-entrancy is what stalled the quit. surface a failure loudly
          // instead of silently pinning the window open.
          await appWindow.destroy().catch((e: unknown) => clog.error('window destroy failed', e));
        }
      });
    } catch (e: unknown) {
      // the subscription rejected (no window to listen on): quits run with no flush
      clog.warn('close guard inactive (close request subscription failed):', e);
    }
  })();
  return (): void => unlisten?.();
}
