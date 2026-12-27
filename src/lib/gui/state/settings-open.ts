/**
 * settings-open request — the ONE shared action any gui trigger uses to open the
 * settings modal to a specific page (e.g. the confirmation dialog's "confirmation
 * settings" button → the Files page). initApp builds one per app; `n` bumps on
 * every request so repeat requests to the same page still fire. SettingsModal
 * subscribes and honors it (open + select page + scroll to `scrollTo`, an element
 * id inside the page). Requests fired on routes without a mounted SettingsModal
 * are no-ops (the modal guards against stale requests on mount)
 */
import { writable, type Readable, type Writable } from 'svelte/store';

export interface SettingsOpenRequest {
  /** the `selectedPage` id in SettingsModal ('files', 'hotkeys', 'tool:<id>', …) */
  page: string;
  /** optional element id within the page to scroll into view */
  scrollTo?: string;
  n: number;
}

/** the latest settings-open request (null until the first) and the one way to make one */
export interface SettingsOpenReq extends Readable<SettingsOpenRequest | null> {
  open: (page: string, scrollTo?: string) => void;
}

export function createSettingsOpenReq(): SettingsOpenReq {
  const req: Writable<SettingsOpenRequest | null> = writable(null);
  return {
    subscribe: req.subscribe,
    open: (page: string, scrollTo?: string): void => {
      req.update((prev: SettingsOpenRequest | null): SettingsOpenRequest => ({ page, scrollTo, n: (prev?.n ?? 0) + 1 }));
    },
  };
}
