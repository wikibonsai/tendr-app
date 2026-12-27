/** a leading-edge-free debounce timer holding at most one pending fn */
export interface Debounced {
  /** (re)arm the timer; the LATEST fn wins if called repeatedly within the window */
  schedule(fn: () => void): void;
  /** run the pending fn immediately and clear the timer (no-op if nothing pending) */
  flush(): void;
  /** drop the pending fn without running it (no-op if nothing pending) */
  cancel(): void;
}

/**
 * createDebounced — a leading-edge-free debounce timer that waits `ms`.
 *
 * `schedule(fn)` takes the fn per call (Search's callback closes over per-run args;
 * SettingsModal passes a fixed one — both fit). `flush()` runs the pending fn now;
 * `cancel()` drops it. Caller owns teardown — call `cancel()` (or `flush()`) in an
 * effect cleanup / onDestroy. Framework-free, so it's unit-testable with fake timers
 */
export function createDebounced(ms: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: (() => void) | null = null;

  function cancel(): void {
    if (timer) { clearTimeout(timer); timer = null; }
    pending = null;
  }

  function schedule(fn: () => void): void {
    if (timer) clearTimeout(timer);
    pending = fn;
    timer = setTimeout((): void => {
      timer = null;
      const run: (() => void) | null = pending;
      pending = null;
      run?.();
    }, ms);
  }

  function flush(): void {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    const run: (() => void) | null = pending;
    pending = null;
    run?.();
  }

  return { schedule, flush, cancel };
}
