/**
 * a busy label for slow work: `run` shows the label only once its op outlasts the delay, so
 * a quick op never flashes it. With ops overlapping, the newest shown label wins and the
 * older one comes back when it ends. The status bar reads `label` (WindowStatusBar)
 */
import { writable } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';

export interface Busy {
  /** the label of the newest op past the delay; null when none is */
  label: Readable<string | null>;
  /** run `op`, showing `label` once it outlasts the delay; settles as `op` does */
  run<T>(label: string, op: () => Promise<T>): Promise<T>;
}

export function createBusy(delayMs: number = 300): Busy {
  // the ops past the delay, oldest first
  const shown: { label: string }[] = [];
  const label: Writable<string | null> = writable(null);

  function publish(): void {
    label.set((shown.length > 0) ? shown[shown.length - 1].label : null);
  }

  async function run<T>(text: string, op: () => Promise<T>): Promise<T> {
    const entry: { label: string } = { label: text };
    const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
      shown.push(entry);
      publish();
    }, delayMs);
    try {
      return await op();
    } finally {
      clearTimeout(timer);
      const at: number = shown.indexOf(entry);
      if (at >= 0) {
        shown.splice(at, 1);
        publish();
      }
    }
  }

  return { label: { subscribe: label.subscribe }, run };
}
