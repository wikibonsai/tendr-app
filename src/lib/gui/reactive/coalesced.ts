/** a runner that keeps at most one run in flight */
export interface Coalesced {
  /**
   * run now when idle; during a run, fold into one more run after it. Settles when a run
   * that covers this request ends, and rejects when that run rejects
   */
  request(): Promise<void>;
}

/**
 * createCoalesced — at most one `run` in flight, and every request made during it folds into
 * one more run once it ends. A burst of N requests costs two runs, not N, and the last run
 * still starts after the last request, so it sees every change that asked for it. A rejected
 * run rejects the requests it covered; the folded run still goes. Framework-free, so it's
 * unit-testable without a component
 */
export function createCoalesced(run: () => Promise<void>): Coalesced {
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;

  function request(): Promise<void> {
    if (running === null) {
      running = run().finally((): void => { running = null; });
      return running;
    }
    if (queued === null) {
      const next = (): Promise<void> => {
        queued = null;
        return request();
      };
      queued = running.then(next, next);
    }
    return queued;
  }

  return { request };
}
