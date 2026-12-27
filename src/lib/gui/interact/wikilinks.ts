/**
 * wikilink behavior API — the surface every wikilink click reads to decide how to
 * follow a link, backed by the Wikilinks settings (Settings.wikilinks) and applied by
 * navigate.openFilePath. Obsidian model:
 *   - a plain click de-dups (focus an already-open tab) and otherwise opens in the
 *     current tab — or a new tab when "Always open in new tab" is on;
 *   - a Cmd/Ctrl+click FORCES a new tab/view, bypassing de-dup (the escape hatch for
 *     a second view of a note, e.g. render + edit).
 * navigate reads "Always open in new tab" through alwaysNewTabOn at each open. Pairs
 * with the hover service (interact/hover.ts), which reads the hover-preview side of the settings itself
 */
import type { forage } from '@wikibonsai/synth-core';

/** the "Always open in new tab" setting: on unless set off */
export function alwaysNewTabOn(s: Settings): boolean {
  return s.wikilinks?.alwaysNewTab !== false;
}

/**
 * resolve the unlinked-mention match options from Wikilinks settings, applying the
 * defaults when unset: whole-word + hyphen-aware on, stemming off. Pure (no store read)
 * so the context views can derive it straight from the settings draft. Pairs with the
 * "Unlinked mentions" controls in the Links settings page
 */
export function resolveUnlinkedMatchOpts(
  wl: WikilinkSettings | null | undefined,
): forage.UnlinkedMatchOpts {
  return {
    wordBoundary: wl?.unlinkedMatch?.wordBoundary ?? true,
    hyphenAware: wl?.unlinkedMatch?.hyphenAware ?? true,
    stemming: wl?.unlinkedMatch?.stemming ?? false,
  };
}

export interface ClickModifiers {
  metaKey?: boolean;
  ctrlKey?: boolean;
}

/**
 * whether the click carries the Cmd/Ctrl modifier. navigate (nav-file openFilePath) skips
 * the open-tab de-dup for a modified click and inverts the "always open links in a new tab"
 * setting: with the setting on, a plain click opens a new tab and a modified click opens in
 * the current one. The one place that reads `metaKey || ctrlKey` for click sites
 */
export function newTabForClick(e: ClickModifiers | null | undefined): boolean {
  return !!(e && (e.metaKey || e.ctrlKey));
}

// link activation

/**
 * double-click threshold (ms) — shared by the file tree and knowtree to distinguish a single
 * click (open) from a double-click (RENAME); links have no double-click gesture
 */
export const DBL_CLICK_MS = 220;

/**
 * resolve a link click into a navigation: `open` receives whether the Cmd/Ctrl modifier was
 * held (newTabForClick), and navigate decides the tab from it and the "always open links in
 * a new tab" setting. There is NO double-click gesture: double-clicking a link is just a plain
 * open (the trees use double-click for RENAME, and detecting a link double-click would defer
 * every single click by ~220ms).
 *
 * `_key` is unused (kept for call-site stability)
 */
export function activateLink(
  event: ClickModifiers | null | undefined,
  _key: string,
  open: (newTab: boolean) => void,
): void {
  open(!!(event && (event.metaKey || event.ctrlKey)));
}
