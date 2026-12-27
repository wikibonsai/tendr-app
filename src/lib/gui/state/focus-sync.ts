/**
 * focus-sync conductor — the window-focus disk reconcile lifted out of +page.svelte.
 * It owns the cooldown, the leg order (buffers, then index), the change signal, and the
 * error posture; the concrete legs are injected so the posture is unit-testable.
 *
 * Posture: fileOps.syncExternal PROPAGATES failures (a swallowed resync error reads as
 * "in sync"). This conductor is the catch point: errors funnel to onError (the host
 * surfaces them to the user), a failed pass never consumes the cooldown so the next
 * focus retries, and the first clean pass after a failure signals onRecovered
 */

export const SYNC_COOLDOWN_MS: number = 5000;   // don't re-sync within 5 seconds

export interface FocusSyncDeps {
  hasVault: () => boolean;
  now: () => number;
  /** documents.syncExternal — fold external edits into open, non-dirty buffers */
  syncDocuments: () => Promise<number>;
  /** fileOps.syncExternal — fold what no watcher saw into the index and open docs */
  syncIndex: () => Promise<number>;
  /** either leg applied changes (fired once per pass) */
  onChanged: () => void;
  /** a leg failed (fired once per failed leg); the pass itself never throws */
  onError: (error: unknown) => void;
  /** the first clean pass after a failed one */
  onRecovered: () => void;
}

export interface FocusSync {
  onFocus(): Promise<void>;
}

export function createFocusSync(deps: FocusSyncDeps): FocusSync {
  let lastSync: number = 0;
  let failed: boolean = false;

  async function onFocus(): Promise<void> {
    if (!deps.hasVault()) return;
    const now: number = deps.now();
    if (now - lastSync < SYNC_COOLDOWN_MS) return;
    lastSync = now;

    // the legs are independent: a buffer-sync failure must not starve the index sync
    let changed: number = 0;
    const errors: unknown[] = [];
    try { changed += await deps.syncDocuments(); } catch (error) { errors.push(error); }
    try { changed += await deps.syncIndex(); } catch (error) { errors.push(error); }

    if (changed > 0) { deps.onChanged(); }
    if (errors.length > 0) {
      lastSync = 0;   // a failed pass never consumes the cooldown: the next focus retries
      failed = true;
      for (const error of errors) { deps.onError(error); }
    } else if (failed) {
      failed = false;
      deps.onRecovered();
    }
  }

  return { onFocus };
}
