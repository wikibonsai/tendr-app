/**
 * the pure decision behind the editor's preview-cache sync effect (extracted from
 * Editor.svelte so the branch table is testable off-component). Given the active
 * doc's cache state + whether we just switched tabs + whether preview is showing,
 * decide how to bring `previewHtml` in line with the current content
 */

export type PreviewSyncAction =
  | 'clear'          // no doc for this item → blank the preview
  | 'apply-cached'   // a fresh render is cached → show it immediately (flicker-free toggle)
  | 'render-now'     // new tab + preview visible → render synchronously (don't flash prev doc)
  | 'warm-deferred'  // new tab + preview hidden → warm OFF the tab-switch critical path (setTimeout 0)
  | 'warm-debounced'; // same doc edited → keep current preview, warm in the background (debounced)

export interface PreviewSyncInput {
  hasDoc: boolean;
  /** readPreview(...) != null for the current (item, mkdn, revision) */
  cacheHit: boolean;
  /** the active item differs from the one previewHtml currently reflects (a tab switch) */
  isNewItem: boolean;
  /** preview pane is currently visible for this tab */
  showPreview: boolean;
}

export function decidePreviewSync(input: PreviewSyncInput): PreviewSyncAction {
  if (!input.hasDoc) return 'clear';
  if (input.cacheHit) return 'apply-cached';
  if (input.isNewItem) return input.showPreview ? 'render-now' : 'warm-deferred';
  return 'warm-debounced';
}
