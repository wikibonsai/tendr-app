/**
 * localStorage port: the one path for the app's global (per-install, not per-vault)
 * key/value state such as `lastVault`, the zoom level and the dev-panel log level.
 * Two conditions are expected and handled here: no `localStorage` global (SSR /
 * prerender) is a legitimate empty and stays quiet; a THROWING localStorage (site
 * data blocked, quota exceeded) still yields the fallback but is reported through
 * the logger so the failure is visible in the dock
 */
import { log } from '$lib/system/logger';

const slog = log.scope('storage');

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

/** the stored string for `key`, or null when absent, unavailable, or blocked */
export function readLocalStorage(key: string): string | null {
  const store: Storage | null = storage();
  if (!store) return null;
  try {
    return store.getItem(key);
  } catch (e: unknown) {
    slog.warn(`read of '${key}' failed (localStorage blocked):`, e);
    return null;
  }
}

/** store `value` under `key`; a blocked localStorage is reported, not thrown */
export function writeLocalStorage(key: string, value: string): void {
  const store: Storage | null = storage();
  if (!store) return;
  try {
    store.setItem(key, value);
  } catch (e: unknown) {
    slog.warn(`write of '${key}' failed (localStorage blocked or full):`, e);
  }
}

/** remove `key`; a blocked localStorage is reported, not thrown */
export function removeLocalStorage(key: string): void {
  const store: Storage | null = storage();
  if (!store) return;
  try {
    store.removeItem(key);
  } catch (e: unknown) {
    slog.warn(`remove of '${key}' failed (localStorage blocked):`, e);
  }
}
