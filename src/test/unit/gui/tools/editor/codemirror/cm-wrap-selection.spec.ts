/**
 * tests for selection-wrapping emphasis markers.
 *
 * Typing an emphasis marker (`* _ ` ~`) with a NON-EMPTY selection should wrap
 * the selection in the marker instead of replacing it — and leave the inner text
 * selected so a second keypress nests (`*x*` -> `**x**` = bold). With no
 * selection the handler declines (null) so CodeMirror does its normal insert
 * (no auto-close). The logic is a pure state transform — asserted headless
 */
import { describe, it, expect } from 'vitest';
import { EditorState, EditorSelection } from '@codemirror/state';
import { wrapSelectionTransaction, WRAP_MARKERS } from '$lib/gui/tools/editor/codemirror/cm-wrap-selection';

/**
 * wrap the given selection with `open`/`close`; returns the resulting doc + main
 * selection, or null when there is nothing to wrap
 */
function wrap(
  doc: string,
  ranges: [number, number][],
  open: string,
  close: string = open,
): { doc: string; from: number; to: number; sel: [number, number][] } | null {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h))),
    // EditorState keeps only the main range unless multi-selection is enabled
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  const spec = wrapSelectionTransaction(state, open, close);
  if (!spec) return null;
  const next = state.update(spec).state;
  const main = next.selection.main;
  return {
    doc: next.doc.toString(),
    from: main.from,
    to: main.to,
    sel: next.selection.ranges.map((r): [number, number] => [r.from, r.to]),
  };
}

describe('cm-wrap-selection', () => {

  describe('wraps a selection instead of replacing it', () => {

    it('wraps the selected text in the marker and keeps the inner text selected', () => {
      const r = wrap('hello world', [[0, 5]], '*');
      expect(r).not.toBeNull();
      expect(r!.doc).toBe('*hello* world');
      // 'hello' still selected, now sitting between the markers
      expect([r!.from, r!.to]).toEqual([1, 6]);
    });

    it('wraps a mid-string selection', () => {
      const r = wrap('a bee c', [[2, 5]], '_');
      expect(r!.doc).toBe('a _bee_ c');
      expect([r!.from, r!.to]).toEqual([3, 6]);
    });

    it('nests on a second application (italic -> bold)', () => {
      const state1 = EditorState.create({ doc: 'hello', selection: { anchor: 0, head: 5 } });
      const s1 = state1.update(wrapSelectionTransaction(state1, '*', '*')!).state;
      expect(s1.doc.toString()).toBe('*hello*');
      const s2 = s1.update(wrapSelectionTransaction(s1, '*', '*')!).state;
      expect(s2.doc.toString()).toBe('**hello**');
      expect([s2.selection.main.from, s2.selection.main.to]).toEqual([2, 7]);
    });

  });

  describe('declines when there is nothing to wrap', () => {

    it('returns null for a bare cursor (so CM does its normal insert)', () => {
      expect(wrap('hello', [[5, 5]], '*')).toBeNull();
    });

    it('returns null when every range is empty', () => {
      expect(wrap('hello', [[1, 1], [3, 3]], '*')).toBeNull();
    });

  });

  describe('supports each emphasis marker', () => {

    it.each(Object.keys(WRAP_MARKERS))('wraps with %s', (marker) => {
      const close = WRAP_MARKERS[marker];
      const r = wrap('xy', [[0, 2]], marker, close);
      expect(r!.doc).toBe(`${marker}xy${close}`);
    });

  });

  describe('multi-selection', () => {

    it('wraps every non-empty range', () => {
      const r = wrap('ab cd', [[0, 2], [3, 5]], '*');
      expect(r!.doc).toBe('*ab* *cd*');
      // both ranges wrapped + kept selected
      expect(r!.sel).toEqual([[1, 3], [6, 8]]);
    });

  });

});
