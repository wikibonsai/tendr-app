/**
 * wrapSelectionInput — the inputHandler extension around wrapSelectionTransaction.
 * The pure transform is covered in cm-wrap-selection.spec.ts; this locks the
 * handler seam: an emphasis keystroke over a selection dispatches the wrap (as
 * `input.type`), everything else declines (returns false) so CodeMirror's normal
 * insert runs. Built on a real EditorView; the handler is read off the facet
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState, EditorSelection, type Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  wrapSelectionInput,
  wrapSelectionTransaction,
  WRAP_MARKERS,
} from '$lib/gui/tools/editor/codemirror/cm-wrap-selection';

let view: EditorView | null = null;
let transactions: Transaction[] = [];

/**
 * mount a real view with the extension and return a fire(text) that invokes the
 * registered inputHandler exactly as CM would on a keystroke
 */
function mount(
  doc: string,
  anchor: number,
  head: number,
  markers?: Record<string, string>,
): (text: string) => boolean {
  transactions = [];
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [
        markers ? wrapSelectionInput(markers) : wrapSelectionInput(),
        EditorView.updateListener.of((u) => { transactions.push(...u.transactions); }),
      ],
    }),
  });
  const handlers = view.state.facet(EditorView.inputHandler);
  expect(handlers.length).toBeGreaterThan(0);
  return (text: string): boolean => {
    const v = view!;
    const { from, to } = v.state.selection.main;
    return handlers.some((h) => h(v, from, to, text, () => v.state.update({})));
  };
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('wrapSelectionInput', () => {

  describe('success path', () => {

    it('wraps the selection on an emphasis keystroke and dispatches input.type', () => {
      const fire = mount('hello world', 0, 5);
      expect(fire('*')).toBe(true);
      expect(view!.state.doc.toString()).toBe('*hello* world');
      // inner text stays selected so a second keypress nests
      expect([view!.state.selection.main.from, view!.state.selection.main.to]).toEqual([1, 6]);
      expect(transactions.some((t) => t.isUserEvent('input.type'))).toBe(true);
    });

    it('handles every default marker', () => {
      for (const marker of Object.keys(WRAP_MARKERS)) {
        const fire = mount('xy', 0, 2);
        expect(fire(marker)).toBe(true);
        expect(view!.state.doc.toString()).toBe(`${marker}xy${WRAP_MARKERS[marker]}`);
        view!.destroy();
      }
    });

    it('respects a custom marker map', () => {
      const fire = mount('xy', 0, 2, { '%': '%' });
      expect(fire('*')).toBe(false);          // not in the custom map
      expect(fire('%')).toBe(true);
      expect(view!.state.doc.toString()).toBe('%xy%');
    });

  });

  describe('declines (falls through to normal typing)', () => {

    it('returns false for non-marker text, leaving the doc untouched', () => {
      const fire = mount('hello', 0, 5);
      expect(fire('a')).toBe(false);
      expect(view!.state.doc.toString()).toBe('hello');
    });

    it('returns false on an empty selection (no auto-close)', () => {
      const fire = mount('hello', 3, 3);
      expect(fire('*')).toBe(false);
      expect(view!.state.doc.toString()).toBe('hello');
      expect(transactions.length).toBe(0);
    });

  });

  describe('mixed multi-cursor (transaction-level)', () => {

    it('empty ranges take only the open marker; non-empty ranges wrap', () => {
      const state = EditorState.create({
        doc: 'ab cd',
        selection: EditorSelection.create([
          EditorSelection.range(0, 2),   // 'ab' selected
          EditorSelection.cursor(4),     // bare cursor before 'd'
        ]),
        extensions: [EditorState.allowMultipleSelections.of(true)],
      });
      const spec = wrapSelectionTransaction(state, '*', '*');
      expect(spec).not.toBeNull();
      const next = state.update(spec!).state;
      expect(next.doc.toString()).toBe('*ab* c*d');
      // wrapped range stays selected; the cursor sits after its lone open marker
      expect(next.selection.ranges.map((r): [number, number] => [r.from, r.to]))
        .toEqual([[1, 3], [7, 7]]);
    });

  });

});
