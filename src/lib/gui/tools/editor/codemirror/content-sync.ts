/**
 * content-sync decision for the CodeMirror editor.
 *
 * When an editor tab's document is REPLACED in place (navstack back/forward, or
 * a wikilink follow that reuses the current tab), the `content` prop handed to
 * CodeMirrorEditor changes but the tab (same `activeItemId`) is not recreated —
 * so the per-tab remount does NOT fire. The only thing that can
 * push the new text into the live EditorView is the reactive `$effect` that
 * watches `content`. That effect MUST read `content` before any guard, or Svelte
 * never subscribes it and the editor content freezes (a `!mounted` early-return
 * ahead of the content read leaves a dead effect).
 *
 * This helper isolates the (pure, testable) decision the effect makes
 */
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';

export interface ContentSyncPlan {
  /** replace the view's document with the incoming content */
  sync: boolean;
  /** the replacement is a navigation to a different file (→ scroll to top) */
  navigation: boolean;
}

/**
 * decide whether the incoming `content` prop replaces `current`, the view's document text:
 * no sync when they match, and a navigation when the incoming `filename` prop differs from
 * `lastFilename`, the file the view currently shows
 */
export function planContentSync(
  content: string,
  current: string,
  filename: string,
  lastFilename: string,
): ContentSyncPlan {
  // no-op when unchanged — never clobber the live doc (cursor/selection/scroll)
  if (content === current) return { sync: false, navigation: false };
  return { sync: true, navigation: filename !== lastFilename };
}

/** how to apply a ContentSyncPlan to the live view */
export type SyncAction =
  | { kind: 'none' }
  | { kind: 'reset'; state: EditorState }  // setState → fresh, isolated undo history
  | { kind: 'replace' };                   // dispatch a doc-diff in place, keep history

/**
 * decide HOW to apply the sync. A NAVIGATION (different file in the same tab) returns a
 * FRESH EditorState so the view's undo history RESETS — a plain in-place replace would
 * leave the swap + the previous file's edits in history, so Cmd+Z would pour the old
 * file's content into the new one. A same-file replace (e.g. an external disk change
 * synced in) keeps the view's history/cursor/selection. `buildExtensions` builds the
 * editor's extension set for the fresh state; it must include `history()` for the reset
 * to clear history
 */
export function planSyncAction(
  plan: ContentSyncPlan,
  incoming: string,
  buildExtensions: () => Extension,
): SyncAction {
  if (!plan.sync) return { kind: 'none' };
  if (plan.navigation) {
    return { kind: 'reset', state: EditorState.create({ doc: incoming, extensions: buildExtensions() }) };
  }
  return { kind: 'replace' };
}

/**
 * the MINIMAL change turning `current` into `incoming`: common prefix + suffix
 * stripped, only the differing middle dispatched. A whole-document replace
 * (`{from: 0, to: len}`) collapses CM's position mapping — selection AND the
 * viewport land at the top — as a save/auto-save round-trip would whenever the
 * content comes back normalized (computed attrs, caml shaping). A small change far
 * from the viewport maps cleanly instead. Returns null when the docs are identical
 * (dispatch nothing)
 */
export function minimalReplaceChange(
  current: string,
  incoming: string,
): { from: number; to: number; insert: string } | null {
  if (current === incoming) return null;
  const minLen: number = Math.min(current.length, incoming.length);
  let start: number = 0;
  while (start < minLen && current.charCodeAt(start) === incoming.charCodeAt(start)) start++;
  let endCur: number = current.length;
  let endInc: number = incoming.length;
  while (endCur > start && endInc > start && current.charCodeAt(endCur - 1) === incoming.charCodeAt(endInc - 1)) {
    endCur--;
    endInc--;
  }
  return { from: start, to: endCur, insert: incoming.slice(start, endInc) };
}
