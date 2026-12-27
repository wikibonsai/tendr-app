/**
 * reconfiguredState — a fresh EditorState with the SAME doc + selection as `prev`,
 * under new `extensions`. Used when the editor rebuilds IN PLACE (live/edit/preview
 * mode toggle, a settings change, a file-type switch).
 *
 * Why the selection matters: `EditorState.create` defaults the selection to pos 0.
 * In live mode that parks the caret on the frontmatter's first line, so the reveal
 * engine keeps the frontmatter RAW until you click into the body to move the caret
 * off it — the "switching to live preview needs a click to collapse the yaml into
 * the ⋯" bug. Preserving the caret makes off-cursor concealment apply immediately
 */
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';

export function reconfiguredState(prev: EditorState, extensions: Extension): EditorState {
  return EditorState.create({
    doc: prev.doc.toString(),
    selection: prev.selection,
    extensions,
  });
}
