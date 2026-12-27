/**
 * the config failure toast: while a config load failure stands and the user hasn't
 * dismissed it, the shared stack shows it under the `config` key. A dismissal sets
 * `errorDismissed` (the status bar's chip undoes it); a clean load clears the toast
 */
import { derived, type Readable, type Unsubscriber, type Writable } from 'svelte/store';
import { configErrorFile, configErrorParts } from '$lib/gui/state';
import type { ToastController } from './toast';

const KEY: string = 'config';

export interface ConfigErrorSignals {
  error: Readable<string | null>;
  errorDismissed: Writable<boolean>;
}

/** `open` opens a vault-root config file by name. Lives as long as the app */
export function bridgeConfigToast(
  signals: ConfigErrorSignals,
  toasts: ToastController,
  open: (file: string) => Promise<void>,
): Unsubscriber {
  const shown: Readable<string | null> = derived(
    [signals.error, signals.errorDismissed],
    ([error, dismissed]: [string | null, boolean]): string | null => (dismissed ? null : error),
  );
  return shown.subscribe((error: string | null): void => {
    if (!error) {
      toasts.clear(KEY);
      return;
    }
    const file: string | null = configErrorFile(error);
    const parts: { head: string; excerpt: string | null } = configErrorParts(error);
    toasts.post(KEY, {
      title: 'config error',
      message: parts.head,
      excerpt: parts.excerpt,
      action: file ? { label: `Open ${file}`, failTitle: `Could not open ${file}`, run: () => open(file) } : null,
      ondismiss: (): void => signals.errorDismissed.set(true),
    });
  });
}
