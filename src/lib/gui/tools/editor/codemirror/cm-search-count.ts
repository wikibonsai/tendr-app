/**
 * match counter (k/n) for the CM6 search panel.
 *
 * CM6's built-in panel has no result count, so this pairs a pure counting
 * core (tested) with an updateListener that writes "k/n" into the panel DOM —
 * the same imperative approach as cm-search-panel.ts, and it rides the
 * wrapper styleSearchOptions() builds around the search input
 */

import { getSearchQuery, searchPanelOpen, SearchQuery } from '@codemirror/search';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { EditorState, Extension } from '@codemirror/state';

export interface MatchCount {
  total: number;
  current: number;  // 1-based index of the exactly-selected match; 0 when not on one
  capped: boolean;
}

/** walk cap — a counter is not worth an unbounded scan of a pathological doc */
export const MATCH_COUNT_CAP: number = 1000;

export function countMatches(state: EditorState, query: SearchQuery, cap: number = MATCH_COUNT_CAP): MatchCount {
  if (!query.valid || !query.search) return { total: 0, current: 0, capped: false };
  const sel = state.selection.main;
  let total: number = 0;
  let current: number = 0;
  let capped: boolean = false;
  const cursor = query.getCursor(state);
  while (true) {
    const step = cursor.next();
    if (step.done) break;
    total++;
    if (step.value.from === sel.from && step.value.to === sel.to) current = total;
    if (total >= cap) { capped = true; break; }
  }
  return { total, current, capped };
}

export function formatMatchCount(count: MatchCount): string {
  return `${count.current}/${count.total}${count.capped ? '+' : ''}`;
}

/**
 * insert (or find) the counter span as the FIRST child of the [Aa][×]
 * cluster styleSearchOptions() pins inside the input — flex flow, so the
 * counter can never overlap the buttons
 */
function ensureCountEl(view: EditorView): HTMLElement | null {
  const cluster = view.dom.querySelector('.cm-search .cm-search-options') as HTMLElement | null;
  if (!cluster) return null;  // panel not styled yet
  let el = cluster.querySelector('.cm-search-count') as HTMLElement | null;
  if (!el) {
    el = document.createElement('span');
    el.className = 'cm-search-count';
    el.style.cssText = [
      'font-size:11px', 'font-family:monospace', 'line-height:1', 'margin-right:2px',
      'color:var(--wb-accent-text-color)', 'pointer-events:none', 'white-space:nowrap',
    ].join(';');
    cluster.insertBefore(el, cluster.firstChild);
  }
  return el;
}

/**
 * updateListener extension: recount when the doc, selection, or query moves
 * while the search panel is open. DOM writes go through rAF — the panel's DOM
 * (and our styling pass over it) may land after the state update
 */
export function searchMatchCounter(): Extension {
  let last: string | null = null;
  return EditorView.updateListener.of((update: ViewUpdate) => {
    if (!searchPanelOpen(update.state)) { last = null; return; }
    const query: SearchQuery = getSearchQuery(update.state);
    const text: string = query.search
                       ? formatMatchCount(countMatches(update.state, query))
                       : '';
    if (text === last) return;
    last = text;
    requestAnimationFrame(() => {
      const el: HTMLElement | null = ensureCountEl(update.view);
      if (el) el.textContent = text;
    });
  });
}
