/**
 * vault-config live-reload poller, extracted from routes/+page.svelte.
 *
 * The notify filesystem watcher doesn't deliver reliably on every setup, so config
 * changes are picked up by polling: each tick stats the watched config files and,
 * if any file's mtime has moved off its recorded baseline, fires onChange(vault)
 * so doctype/reltype colors + resolution reload everywhere. Cheap — a handful of
 * stats per tick, and config files change rarely.
 *
 * The side effects (path join / fs exists / fs stat / the reload callback / reading
 * the current vault) are injected so the polling semantics stay unit-testable
 * without a real filesystem or timers. start()/stop() are thin setInterval wrappers;
 * the behavior lives in prime()/check()
 */
import { log } from '$lib/system/logger';

const wlog = log.scope('config-watcher');

export interface ConfigWatcherDeps {
  /** config filenames to watch, relative to the vault (e.g. config.toml) */
  files: string[];
  /** current vault path; '' (or falsy) means no vault → polling short-circuits */
  getVault: () => string;
  /** join a vault path and a filename into a full path */
  join: (vault: string, name: string) => Promise<string>;
  /** does the file at `path` exist */
  exists: (path: string) => Promise<boolean>;
  /** stat the file at `path` (only `mtime` is used) */
  stat: (path: string) => Promise<{ mtime: number }>;
  /** called with the vault when a watched file changed since its baseline */
  onChange: (vault: string) => void | Promise<void>;
  /** poll cadence in ms (default 2000) */
  intervalMs?: number;
}

export interface ConfigWatcher {
  /** record the current mtimes as the baseline; never fires onChange. resolves to false */
  prime(): Promise<boolean>;
  /**
   * one poll tick: re-stat and fire onChange(vault) if any watched file moved off
   * its baseline. re-baselines every file it sees. resolves to whether a change fired
   */
  check(): Promise<boolean>;
  /** prime the baseline, then poll every intervalMs until stop() */
  start(): Promise<void>;
  /** stop polling (safe to call when not started) */
  stop(): void;
}

export function createConfigWatcher(deps: ConfigWatcherDeps): ConfigWatcher {
  const mtimes: Record<string, number> = {};
  // files whose last read failed: logged once when they start failing, once when they recover
  const failing: Set<string> = new Set();
  let timer: ReturnType<typeof setInterval> | null = null;

  // one pass over the watched files. when `fire` is false (the priming pass) it only
  // records baselines; when true it flags a change for any file whose mtime differs
  // from a PREVIOUSLY-RECORDED baseline — a file that had no baseline (absent at prime)
  // is merely recorded on first sighting, so appearing alone never fires.
  async function poll(fire: boolean): Promise<boolean> {
    const vault: string = deps.getVault();
    if (!vault) return false;
    let changed: boolean = false;
    for (const nm of deps.files) {
      try {
        const p: string = await deps.join(vault, nm);
        if (!(await deps.exists(p))) continue;
        const st = await deps.stat(p);
        if (fire && mtimes[nm] !== undefined && mtimes[nm] !== st.mtime) changed = true;
        mtimes[nm] = st.mtime;
        if (failing.delete(nm)) wlog.info(`${nm} is readable again, live reload resumed`);
      } catch (err) {
        // one file's failure must not stop the others; it logs once per run, not per tick
        if (!failing.has(nm)) wlog.warn(`cannot read ${nm}, live reload paused for it:`, err);
        failing.add(nm);
      }
    }
    if (changed) await deps.onChange(vault);
    return changed;
  }

  const prime = (): Promise<boolean> => poll(false);
  const check = (): Promise<boolean> => poll(true);

  return {
    prime,
    check,
    async start(): Promise<void> {
      await prime();
      // detached on a timer, so it carries its own reporting .catch — an onChange
      // (reload) rejection on a tick must not become an unhandled rejection.
      timer = setInterval((): void => {
        check().catch((err: unknown): void => wlog.error('poll tick failed:', err));
      }, deps.intervalMs ?? 2000);
    },
    stop(): void {
      if (timer) { clearInterval(timer); timer = null; }
    },
  };
}
