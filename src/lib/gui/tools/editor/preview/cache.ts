/**
 * rendered-preview cache.
 *
 * Keeps the rendered markdown HTML for open documents keyed by itemId, so
 * toggling edit/view (or switching tabs while previewing) is an instant view
 * swap instead of a re-render — which is what makes the toggle flicker-free
 * (a synchronous cache hit means no async render between the toggle and paint).
 *
 * An entry is only valid for the exact (content, caudex-revision) it was
 * rendered against: editing the doc or a caudex index change (zombie
 * resolution) misses the cache and triggers a fresh render
 */

interface PreviewEntry {
  mkdn: string;
  revision: number;
  html: string;
}

const cache: Map<string, PreviewEntry> = new Map();

/** rendered HTML for this item iff it matches the current content + revision */
export function readPreview(itemId: string, mkdn: string, revision: number): string | null {
  const entry = cache.get(itemId);
  if (entry && entry.mkdn === mkdn && entry.revision === revision) return entry.html;
  return null;
}

/** store the rendered HTML for an item against the content + revision it reflects */
export function writePreview(itemId: string, mkdn: string, revision: number, html: string): void {
  cache.set(itemId, { mkdn, revision, html });
}

/** drop an item's cached preview (e.g. on tab close) */
export function dropPreview(itemId: string): void {
  cache.delete(itemId);
}
