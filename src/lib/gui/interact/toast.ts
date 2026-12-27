/**
 * toast store: the one place a failure or a notice tells the user (a delete, a save, a
 * config load, a state file changed outside the app).
 *
 *   toasts.fail(`Could not delete "${name}"`, error);   // one failure
 *   toasts.notify('settings.json changed outside the app', detail);  // one notice: nothing failed
 *   toasts.post('config', { title, message, ... });      // a standing condition, by key
 *   toasts.clear('config');                              // the condition ended
 *   const save = toasts.standing('settings-save', 'Could not save settings');
 *   save.fail(error);  save.clear();                     // a failure that lasts until a retry works
 *
 * Each failure keeps the original error message and is logged as an error; a notice logs
 * at info. Toasts stack oldest first and stay until dismissed or cleared: a failure the
 * user never saw is a silent failure. A single <ToastStack> host subscribes, renders each
 * toast in its kind's tone, and calls `dismiss()` and `act()`
 */
import { writable, get, type Readable } from 'svelte/store';
import { log } from '$lib/system/logger';

const tlog = log.scope('toast');

export interface ToastAction {
  /** the button's title, e.g. `Open config.toml` */
  label: string;
  /** the toast a failed run raises, e.g. `Could not open config.toml` */
  failTitle: string;
  run: () => Promise<void>;
}

/** how the host renders a toast: a failure in the error tone, a notice in the neutral tone */
export type ToastKind = 'failure' | 'notice';

export interface Toast {
  id: number;
  /** a failure (fail, post, standing) or a notice (notify) */
  kind: ToastKind;
  /** a standing condition's key; null for a one-off failure or a notice */
  key: string | null;
  title: string;
  /** the original error's message, or a notice's detail */
  message: string;
  /** preformatted detail (a parser's excerpt with its `^` caret) */
  excerpt: string | null;
  action: ToastAction | null;
  /** the user closed it (a clear is not a dismissal) */
  ondismiss: (() => void) | null;
}

export interface ToastPost {
  title: string;
  message: string;
  excerpt: string | null;
  action: ToastAction | null;
  ondismiss: (() => void) | null;
}

/** a failure that lasts until a retry works (a save that keeps failing) */
export interface StandingFailure {
  /** the first fail shows and logs; repeats while it lasts do nothing, so a dismissal holds */
  fail(error: unknown): void;
  /** the operation worked: remove the toast and end the failure */
  clear(): void;
}

export interface ToastController {
  toasts: Readable<Toast[]>;
  /** tell the user an operation failed, and why */
  fail: (title: string, error: unknown) => void;
  /** tell the user something happened that is not a failure (a file changed outside the app), and what */
  notify: (title: string, detail: string) => void;
  /** show the toast for a standing condition; posting its key again replaces it in place */
  post: (key: string, toast: ToastPost) => void;
  /** the condition ended: remove its toast */
  clear: (key: string) => void;
  /** a keyed failure that shows once per run of failures and clears when the operation works */
  standing: (key: string, title: string) => StandingFailure;
  /** host → the user closed this toast */
  dismiss: (id: number) => void;
  /** host → the user clicked this toast; a failed run becomes its own toast */
  act: (id: number) => Promise<void>;
}

export function createToasts(): ToastController {
  const toasts = writable<Toast[]>([]);
  let nextId: number = 0;

  function fail(title: string, error: unknown): void {
    tlog.error(`${title}:`, error);
    const message: string = error instanceof Error ? error.message : String(error);
    const toast: Toast = { id: nextId++, kind: 'failure', key: null, title, message, excerpt: null, action: null, ondismiss: null };
    toasts.update((list: Toast[]): Toast[] => [...list, toast]);
  }

  function notify(title: string, detail: string): void {
    tlog.info(`${title}:`, detail);
    const toast: Toast = { id: nextId++, kind: 'notice', key: null, title, message: detail, excerpt: null, action: null, ondismiss: null };
    toasts.update((list: Toast[]): Toast[] => [...list, toast]);
  }

  function post(key: string, next: ToastPost): void {
    toasts.update((list: Toast[]): Toast[] => {
      const at: number = list.findIndex((toast: Toast): boolean => toast.key === key);
      const id: number = at === -1 ? nextId++ : list[at].id;
      const toast: Toast = { id, kind: 'failure', key, title: next.title, message: next.message, excerpt: next.excerpt, action: next.action, ondismiss: next.ondismiss };
      return at === -1 ? [...list, toast] : list.map((t: Toast, i: number): Toast => (i === at ? toast : t));
    });
  }

  function clear(key: string): void {
    toasts.update((list: Toast[]): Toast[] => list.filter((toast: Toast): boolean => toast.key !== key));
  }

  function standing(key: string, title: string): StandingFailure {
    let active: boolean = false;
    return {
      fail(error: unknown): void {
        if (active) return;
        active = true;
        tlog.error(`${title}:`, error);
        const message: string = error instanceof Error ? error.message : String(error);
        post(key, { title, message, excerpt: null, action: null, ondismiss: null });
      },
      clear(): void {
        active = false;
        clear(key);
      },
    };
  }

  function dismiss(id: number): void {
    const toast: Toast | undefined = get(toasts).find((t: Toast): boolean => t.id === id);
    if (!toast) return;
    toasts.update((list: Toast[]): Toast[] => list.filter((t: Toast): boolean => t.id !== id));
    toast.ondismiss?.();
  }

  async function act(id: number): Promise<void> {
    const action: ToastAction | null | undefined = get(toasts).find((t: Toast): boolean => t.id === id)?.action;
    if (!action) return;
    try {
      await action.run();
    } catch (e) {
      fail(action.failTitle, e);
    }
  }

  return { toasts: { subscribe: toasts.subscribe }, fail, notify, post, clear, standing, dismiss, act };
}
