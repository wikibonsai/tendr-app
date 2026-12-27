/**
 * search highlight decorations for the CodeMirror editor.
 *
 * StateField + effects for highlighting search results from the
 * vault-wide search view (yellow highlights, separate from CM6's
 * built-in find panel green highlights).
 *
 * The field resolves spans (0-indexed line + col) against the doc it holds: a
 * stale span, on a line the doc no longer has or running past its end, paints nothing
 */

import { StateEffect, StateField, type Range, type Text } from '@codemirror/state';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';

import type { SearchHighlightSpan } from '$lib/gui/state';

export const setSearchHighlights = StateEffect.define<SearchHighlightSpan[]>();
export const clearSearchHighlights = StateEffect.define<null>();

const searchHighlightMark = Decoration.mark({ class: 'cm-search-highlight' });

export const searchHighlightField = StateField.define<DecorationSet>({
  create() { return Decoration.none; },
  update(decos, tr) {
    for (const e of tr.effects) {
      if (e.is(setSearchHighlights)) {
        const doc: Text = tr.state.doc;
        const marks: Range<Decoration>[] = [];
        for (const s of e.value) {
          if (s.line < 0 || s.line >= doc.lines) continue;
          const from: number = doc.line(s.line + 1).from + s.col;
          const to: number = from + s.length;
          if (to <= doc.length) marks.push(searchHighlightMark.range(from, to));
        }
        return Decoration.set(marks, true);
      }
      if (e.is(clearSearchHighlights)) {
        return Decoration.none;
      }
    }
    return decos.map(tr.changes);
  },
  provide: f => EditorView.decorations.from(f),
});
