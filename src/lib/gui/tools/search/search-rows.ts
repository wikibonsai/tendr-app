/**
 * pure position math for the Search tool — extracted from Search.svelte.
 *
 * forage-search reports matches as (line + col spans); ContextItem's accordion
 * machinery wants absolute character offsets in the file's TEXT. buildRow maps
 * one result file's matches to positioned occurrences, so snippet windows,
 * line numbers, and mark extents apply unchanged
 */
import type { RefOccurrence } from '$lib/gui/components/widget/ContextItem.svelte';
import type { forage, kernel } from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

/** one file of the search command's answer, addressed by uri */
export type SearchFile = kernel.CmdReturns<'search'>['files'][number];

/**
 * one row per result file: matches (line + col spans) become positioned occurrences in the
 * file's TEXT; matchAt maps each occurrence's offset back to its match for open/highlight
 */
export interface SearchRow {
  result: SearchFile;
  refs: RefOccurrence[];
  matchAt: Map<number, forage.SearchMatch>;
}


/** map a result's (line, col) match spans onto absolute offsets in `content` */
export function buildRow(result: SearchFile, content: string): SearchRow {
  const lineStarts: number[] = twine.computeLineStarts(content);
  const refs: RefOccurrence[] = [];
  const matchAt = new Map<number, forage.SearchMatch>();
  for (const m of result.matches) {
    const base: number = lineStarts[m.line] ?? 0;
    for (const sp of m.spans) {
      const pos: number = base + sp.col;
      refs.push({ position: pos, length: sp.length });
      matchAt.set(pos, m);
    }
  }
  return { result, refs, matchAt };
}
