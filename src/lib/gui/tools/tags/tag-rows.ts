/**
 * tag-row assembly for the Tags view — pure fn over the tag-index.
 *
 * Groups each tag's occurrences by file (dedupe to one row per path, counting
 * repeats and keeping the first occurrence as the jump target), applies the
 * view's lowercase filter, and sorts most-used first with an alpha tiebreak
 */

import { twine } from '@wikibonsai/synth-core';

import type { TagIndex, TagLocation } from '$lib/gui/tools/tags/tag-index';

export interface TagFileRow {
  path: string;
  base: string;       // display name (basename, no .md)
  count: number;
  first: TagLocation; // jump target
}
export interface TagRow {
  tag: string;
  total: number;
  files: TagFileRow[];
}

export function buildTagRows(index: TagIndex, filterLower: string): TagRow[] {
  const built: TagRow[] = [];
  for (const [tag, locs] of index) {
    if (filterLower && !tag.toLowerCase().includes(filterLower)) continue;
    const byPath: Map<string, TagFileRow> = new Map();
    for (const loc of locs) {
      const row: TagFileRow | undefined = byPath.get(loc.path);
      if (row) {
        row.count++;
      } else {
        byPath.set(loc.path, {
          path: loc.path,
          base: twine.filename(loc.path),
          count: 1,
          first: loc,
        });
      }
    }
    built.push({ tag, total: locs.length, files: [...byPath.values()] });
  }
  // most-used first, alpha tiebreak (same rule as the graph's chips)
  built.sort((a, b) => (b.total - a.total) || a.tag.localeCompare(b.tag));
  return built;
}
