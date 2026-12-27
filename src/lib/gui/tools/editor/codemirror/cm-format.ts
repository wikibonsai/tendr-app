/**
 * formatting hotkeys — ⌘B / ⌘I / ⌘E toggle markdown emphasis around the
 * selection. Complements cm-wrap-selection (which handles TYPING a marker over a
 * selection): these are keyboard commands with TOGGLE semantics — wrap if the
 * selection isn't already wrapped by the marker, strip if it is. On a bare
 * cursor they drop an empty pair so you can type inside
 */
import { EditorSelection, type EditorState } from '@codemirror/state';
import { EditorView, type Command, type KeyBinding } from '@codemirror/view';

/**
 * toggle `marker` around the selection: strip it when the selection is already
 * immediately wrapped by it, else wrap. Empty ranges get an empty pair with the
 * caret between the markers. Pure — returns a transaction spec
 */
export function toggleMarkerTransaction(
  state: EditorState,
  marker: string,
): ReturnType<EditorState['changeByRange']> {
  const len: number = marker.length;
  const doc = state.doc;
  return state.changeByRange((range) => {
    if (range.empty) {
      return {
        changes: { from: range.from, insert: marker + marker },
        range: EditorSelection.cursor(range.from + len),
      };
    }
    const before: string = doc.sliceString(Math.max(0, range.from - len), range.from);
    const after: string = doc.sliceString(range.to, Math.min(doc.length, range.to + len));
    if (before === marker && after === marker) {
      // strip the surrounding markers, keep the inner text selected
      return {
        changes: [
          { from: range.from - len, to: range.from },
          { from: range.to, to: range.to + len },
        ],
        range: EditorSelection.range(range.from - len, range.to - len),
      };
    }
    // wrap, keeping the inner text selected
    return {
      changes: [
        { from: range.from, insert: marker },
        { from: range.to, insert: marker },
      ],
      range: EditorSelection.range(range.from + len, range.to + len),
    };
  });
}

/** a CodeMirror command that toggles `marker` around the current selection */
export function toggleMarkerCommand(marker: string): Command {
  return (view: EditorView): boolean => {
    view.dispatch(view.state.update(toggleMarkerTransaction(view.state, marker), {
      userEvent: 'input',
      scrollIntoView: true,
    }));
    return true;
  };
}

/** which marker family an emphasis uses — chosen per-emphasis in editor settings */
export type EmphasisStyle = 'star' | 'underscore';

/**
 * the bold + italic markers for the chosen styles — set independently so e.g.
 * bold can be `**` while italic is `_` (inline code is always a backtick)
 */
export function emphasisMarkers(
  boldStyle: EmphasisStyle,
  italicStyle: EmphasisStyle,
): { bold: string; italic: string } {
  return {
    bold: boldStyle === 'underscore' ? '__' : '**',
    italic: italicStyle === 'underscore' ? '_' : '*',
  };
}

/**
 * ⌘/Ctrl bold · italic · inline-code (Mod = Cmd on macOS, Ctrl elsewhere).
 * Bold and italic markers follow their independently-configured styles
 */
export function formatKeymap(
  boldStyle: EmphasisStyle = 'star',
  italicStyle: EmphasisStyle = 'star',
): KeyBinding[] {
  const { bold, italic } = emphasisMarkers(boldStyle, italicStyle);
  return [
    { key: 'Mod-b', run: toggleMarkerCommand(bold), preventDefault: true },
    { key: 'Mod-i', run: toggleMarkerCommand(italic), preventDefault: true },
    { key: 'Mod-e', run: toggleMarkerCommand('`'), preventDefault: true },
  ];
}
