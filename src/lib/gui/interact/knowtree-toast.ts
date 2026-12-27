/**
 * the knowtree build failed toast: while the outline's fatal error stands (a broken outline,
 * a configured root no index file has) and the user hasn't dismissed it, the shared stack
 * shows it under the `knowtree` key and points to the knowtree, whose status badge holds the
 * message. A changing error updates the toast in place; a dismissal holds until a build
 * lands clean, which clears the toast. A refused index raises none: the refused index toast
 * (index-toast.ts) already stands, and the knowtree points to the file tree. Clicking it
 * opens the knowtree with its log popover
 */
import type { Readable, Unsubscriber } from 'svelte/store';
import type { ToastController } from './toast';

const KEY: string = 'knowtree';

/** where the error is read: the caudex core's knowtree error and index error */
export interface KnowtreeErrorSource {
  knowtreeError(): string | null;
  indexError(): string | null;
}

/** the error's first line up to its first colon: the toast's one line summary */
function headline(error: string): string {
  const line: string = error.split('\n')[0];
  const at: number = line.indexOf(':');
  return (at === -1 ? line : line.slice(0, at)).trim();
}

/**
 * `revision` is the structural revision a build lands on; `show` opens the knowtree's log.
 * Lives as long as the app
 */
export function bridgeKnowtreeToast(
  revision: Readable<number>,
  source: KnowtreeErrorSource,
  toasts: ToastController,
  show: () => Promise<void>,
): Unsubscriber {
  let dismissed: boolean = false;
  return revision.subscribe((): void => {
    const error: string | null = source.indexError() ? null : source.knowtreeError();
    if (!error) {
      dismissed = false;
      toasts.clear(KEY);
      return;
    }
    if (dismissed) return;
    toasts.post(KEY, {
      title: 'knowtree build failed',
      message: `${headline(error)}: see the knowtree`,
      excerpt: null,
      action: { label: 'Show in knowtree', failTitle: 'Could not open the knowtree', run: show },
      ondismiss: (): void => { dismissed = true; },
    });
  });
}
