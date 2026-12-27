/**
 * useEditorPreviewCache — the editor's preview-render/cache orchestration, extracted
 * from Editor.svelte. Owns `previewHtml`/`previewHtmlKey` reactive state and the sync
 * effect that keeps them in line with the active doc's cache (render on miss, apply on
 * hit, warm in the background off the tab-switch critical path). The BRANCH decision is
 * the pure `decidePreviewSync`; here we own the state, the async race-guard, and timing.
 *
 * Reactive deps are injected as getters (the usePaneScrollPersist idiom): the sync
 * $effect reads them, so it re-runs when the active item / doc / caudex revision /
 * preview visibility change. HTML production stays in preview/render; caching in
 * preview/cache
 */
import { readPreview, writePreview } from './cache';
import { renderPreviewHtml, type PreviewDeps } from './render';
import { decidePreviewSync } from './preview-sync';

export interface PreviewCacheDeps {
  /** the active tab's item id (reactive) */
  getActiveItemId: () => string;
  /** the open doc for an item, or undefined (reactive read of the documents store) */
  getDoc: (itemId: string) => { mkdn: string } | undefined;
  /** the current caudex revision (reactive) — a bump invalidates cached renders */
  getRevision: () => number;
  /** whether the preview pane is currently visible for this tab (reactive) */
  getShowPreview: () => boolean;
  /** the per-file scroll/render key MarkdownPreview gates its scroll restore on */
  fileKeyOf: (itemId: string) => string;
  /** build the render dependencies (markdown-it instance, openAttr, describe, read) */
  buildRenderDeps: () => PreviewDeps;
}

export interface PreviewCache {
  /** the html to feed MarkdownPreview (reactive) */
  readonly previewHtml: string;
  /** the file-key previewHtml reflects — MarkdownPreview gates scroll restore on it (reactive) */
  readonly previewHtmlKey: string;
  /** force the visible preview to reflect the current content now (toggle-in) */
  ensurePreviewFresh(): void;
  /** cancel a pending background warm render (call from the host's onDestroy) */
  dispose(): void;
}

export function useEditorPreviewCache(deps: PreviewCacheDeps): PreviewCache {
  const { getActiveItemId, getDoc, getRevision, getShowPreview, fileKeyOf, buildRenderDeps } = deps;

  let previewHtml: string = $state('');
  let previewHtmlKey: string = $state('');
  // non-reactive: which item previewHtml currently reflects (distinguishes a tab
  // switch from an in-place edit so we don't flash the previous doc).
  let previewItem: string = '';
  let previewRenderTimer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(): void {
    if (previewRenderTimer) { clearTimeout(previewRenderTimer); previewRenderTimer = null; }
  }

  // Render markdown → cache → (if still current) show it. Rendering may be async
  // (embed pre-loading), so guard against races on completion (a tab switch or another
  // edit can land before the promise resolves).
  function renderPreview(itemId: string, mkdn: string, revision: number): void {
    const rdeps: PreviewDeps = buildRenderDeps();
    const apply = (html: string): void => {
      writePreview(itemId, mkdn, revision, html);
      if (getActiveItemId() === itemId && getDoc(itemId)?.mkdn === mkdn && getRevision() === revision) {
        previewHtml = html;
        previewHtmlKey = fileKeyOf(itemId);
        previewItem = itemId;
      }
    };
    const out: string | Promise<string> = renderPreviewHtml(mkdn, rdeps);
    if (out instanceof Promise) { out.then(apply); } else { apply(out); }
  }

  function ensurePreviewFresh(): void {
    const id: string = getActiveItemId();
    const doc = getDoc(id);
    if (!doc) return;
    const revision: number = getRevision();
    if (readPreview(id, doc.mkdn, revision) != null) return; // already fresh
    clearTimer();
    renderPreview(id, doc.mkdn, revision);
  }

  // Keep previewHtml in sync with the render cache for the active doc — whether or not
  // preview is showing — so toggling edit/view is an instant, flicker-free swap.
  $effect(() => {
    const revision: number = getRevision();
    const id: string = getActiveItemId();
    const doc = getDoc(id);
    const mkdn: string | undefined = doc?.mkdn;
    const cached: string | null = doc ? readPreview(id, mkdn as string, revision) : null;
    const action = decidePreviewSync({
      hasDoc: !!doc,
      cacheHit: cached != null,
      isNewItem: id !== previewItem,
      showPreview: getShowPreview(),
    });
    switch (action) {
      case 'clear':
        previewHtml = ''; previewHtmlKey = fileKeyOf(id); previewItem = id;
        return;
      case 'apply-cached':
        previewHtml = cached as string; previewHtmlKey = fileKeyOf(id); previewItem = id;
        return;
      case 'render-now':
        renderPreview(id, mkdn as string, revision);
        return;
      case 'warm-deferred':
        // preview hidden (edit mode) → warm OFF the tab-switch critical path (markdown-it
        // renders synchronously, so warming a not-shown preview inline would block tab select).
        clearTimer();
        previewRenderTimer = setTimeout(() => renderPreview(id, mkdn as string, revision), 0);
        return;
      case 'warm-debounced':
        // same doc edited → keep the current preview, warm the next toggle in the background.
        clearTimer();
        previewRenderTimer = setTimeout(() => renderPreview(id, mkdn as string, revision), 200);
        return;
    }
  });

  return {
    get previewHtml(): string { return previewHtml; },
    get previewHtmlKey(): string { return previewHtmlKey; },
    ensurePreviewFresh,
    dispose: clearTimer,
  };
}
