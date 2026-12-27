/**
 * vault search results paint as highlights in the open doc. A result can go stale (the
 * doc changed since the search ran): a span on a missing line or past the doc end paints
 * nothing, while the rest of the results still paint
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';

import { searchHighlightField, setSearchHighlights, clearSearchHighlights } from '$lib/gui/tools/editor/codemirror/cm-search-highlights';
import type { SearchHighlightSpan } from '$lib/gui/state';

const DOC: string = 'alpha beta\n'
                  + 'gamma';

function base(): EditorState {
  return EditorState.create({ doc: DOC, extensions: [searchHighlightField] });
}

function paint(spans: SearchHighlightSpan[], state: EditorState = base()): EditorState {
  return state.update({ effects: setSearchHighlights.of(spans) }).state;
}

function painted(state: EditorState): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const decos: DecorationSet = state.field(searchHighlightField);
  decos.between(0, state.doc.length, (from: number, to: number): void => { out.push({ from, to }); });
  return out;
}

describe('cm-search-highlights: search spans paint on the doc', () => {

  it('spans paint on their 1-indexed doc lines', () => {
    expect(painted(paint([{ line: 0, col: 6, length: 4 }, { line: 1, col: 0, length: 5 }])))
      .toEqual([{ from: 6, to: 10 }, { from: 11, to: 16 }]);
  });

  it('clear removes every highlight', () => {
    const state: EditorState = paint([{ line: 0, col: 0, length: 5 }]);
    expect(painted(state.update({ effects: clearSearchHighlights.of(null) }).state)).toEqual([]);
  });

  it('EDGE: a span on a line the doc no longer has paints nothing, the rest still paint', () => {
    expect(painted(paint([{ line: 7, col: 0, length: 3 }, { line: 1, col: 0, length: 5 }])))
      .toEqual([{ from: 11, to: 16 }]);
  });

  it('FAILURE: a span running past the doc end paints nothing and does not throw', () => {
    expect(painted(paint([{ line: 1, col: 2, length: 40 }, { line: 0, col: 0, length: 5 }])))
      .toEqual([{ from: 0, to: 5 }]);
  });

});
