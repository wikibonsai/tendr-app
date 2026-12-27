/**
 * the refused index toast: while the index refuses (duplicate filenames or a failed build)
 * and the user hasn't dismissed it, the shared stack shows it under the `index` key and
 * points to the file tree, whose status badge lists the details. A changing refusal updates
 * the toast in place; a dismissal holds until the index is clean, which clears the toast.
 * Clicking it opens the file tree with its index log popover open
 */
import type { Readable, Unsubscriber } from 'svelte/store';
import type { CaudexCore } from '@wikibonsai/synth-core';
import type { ToastController } from './toast';

const KEY: string = 'index';

type Duplicate = ReturnType<CaudexCore['duplicates']>[number];

/** where the refusal is read: the caudex core's index error and duplicates */
export interface IndexErrorSource {
  indexError(): string | null;
  duplicates(): ReturnType<CaudexCore['duplicates']>;
}

/**
 * `revision` is the structural revision a refusal lands on; `show` opens the file tree's
 * index log. Lives as long as the app
 */
export function bridgeIndexToast(
  revision: Readable<number>,
  source: IndexErrorSource,
  toasts: ToastController,
  show: () => Promise<void>,
): Unsubscriber {
  let dismissed: boolean = false;
  return revision.subscribe((): void => {
    const error: string | null = source.indexError();
    if (!error) {
      dismissed = false;
      toasts.clear(KEY);
      return;
    }
    if (dismissed) return;
    const files: number = source.duplicates().reduce((n: number, d: Duplicate): number => n + d.uris.length, 0);
    const what: string = (files > 0) ? `${files} files share a filename` : error;
    toasts.post(KEY, {
      title: 'index refused',
      message: `${what}: see the file tree`,
      excerpt: null,
      action: { label: 'Show in file tree', failTitle: 'Could not open the file tree', run: show },
      ondismiss: (): void => { dismissed = true; },
    });
  });
}
