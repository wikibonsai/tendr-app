/**
 * selection-wrapping emphasis markers (E2).
 *
 * Typing a markdown emphasis marker (`* _ ` ~`) while text is selected should
 * WRAP the selection in the marker rather than replace it — Obsidian's behavior.
 * We do NOT auto-close these on an empty cursor (that would fight `* list`,
 * `*italic`, etc.), so this is deliberately narrower than `closeBrackets`: it
 * only ever fires when there is a non-empty selection to wrap. The inner text
 * stays selected afterward, so a second keypress nests (`*x*` -> `**x**` = bold)
 */
import { EditorSelection, type EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** marker -> its closing counterpart (all symmetric today, but kept explicit) */
export const WRAP_MARKERS: Record<string, string> = {
  '*': '*',   // italic (x1) / bold (x2)
  '_': '_',   // italic / bold — underscore flavor
  '`': '`',   // inline code
  '~': '~',   // strikethrough (x2)
};

/**
 * build the wrap transaction for the current selection, or null when nothing is
 * selected (caller should then fall through to CodeMirror's normal insert).
 * Each non-empty range is wrapped and kept selected; empty ranges just take the
 * open marker (so a mixed multi-cursor still behaves)
 */
export function wrapSelectionTransaction(
  state: EditorState,
  open: string,
  close: string,
): ReturnType<EditorState['changeByRange']> | null {
  if (!state.selection.ranges.some((r): boolean => !r.empty)) return null;
  return state.changeByRange((range) => {
    if (range.empty) {
      return {
        changes: { from: range.from, insert: open },
        range: EditorSelection.cursor(range.from + open.length),
      };
    }
    return {
      changes: [
        { from: range.from, insert: open },
        { from: range.to, insert: close },
      ],
      range: EditorSelection.range(range.from + open.length, range.to + open.length),
    };
  });
}

/**
 * the input-handler extension: intercept an emphasis-marker keystroke that lands
 * on a selection and wrap it. Returns false (declines) otherwise, so ordinary
 * typing — including a lone `*`/`_` — is untouched
 */
export function wrapSelectionInput(markers: Record<string, string> = WRAP_MARKERS): Extension {
  return EditorView.inputHandler.of((view, _from, _to, text): boolean => {
    const close: string | undefined = markers[text];
    if (close === undefined) return false;
    const spec = wrapSelectionTransaction(view.state, text, close);
    if (!spec) return false;
    view.dispatch(view.state.update(spec, { userEvent: 'input.type', scrollIntoView: true }));
    return true;
  });
}
