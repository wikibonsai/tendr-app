/**
 * console dock shortcut (with the General tab's debug toggle on): ⌘/Ctrl+Alt+D
 * toggles the bottom log panel. The panel itself renders in +page (docked under the Main pane, between the
 * sidebars); this shortcut just flips the app's `consoleOpen` store so it works app-wide.
 * Mounted from +layout's onMount; returns the cleanup fn
 */

import type { Writable } from 'svelte/store';

/** the console (icon, dock, shortcut) exists while debug is on, in every build */
export function consoleEnabled(settings: Settings): boolean {
  return settings.debug === true;
}

/** `getSettings` is read per keypress, so toggling debug needs no remount */
export function mountConsoleShortcut(getSettings: () => Settings, consoleOpen: Writable<boolean>): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (!consoleEnabled(getSettings())) return;
    // e.code (physical key) — on macOS ⌥+D yields '∂', so e.key wouldn't match
    if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyD') {
      e.preventDefault();
      consoleOpen.update((v: boolean) => !v);
    }
  };
  // CAPTURE phase: editor/hotkey handlers swallow keydown before it bubbles to
  // window, so listen on the way DOWN to catch the chord regardless.
  window.addEventListener('keydown', onKey, true);
  return (): void => window.removeEventListener('keydown', onKey, true);
}
