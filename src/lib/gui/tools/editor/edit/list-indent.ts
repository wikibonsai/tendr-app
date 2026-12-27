/**
 * edit-mode list hanging-indent (E1).
 *
 * In raw ✏️ edit mode CodeMirror wraps a long list item back to the line's left
 * margin — so the continuation sits to the LEFT of the bullet. (Live + preview
 * render lists structurally and don't have this problem.) This gives each list /
 * blockquote line a hanging indent: the first visual row keeps its normal start,
 * wrapped rows indent under the text after the marker.
 *
 * The content font is monospace, so the marker's CHAR width == its `ch` width —
 * `text-indent:-Nch` on the (block) line pulls the first row back to the margin
 * while `padding-left` indents every row, leaving wrapped rows hanging by N
 */
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';

/** leading whitespace + an unordered bullet or an ordered number, then space(s) */
const LIST_MARKER_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)/;
/** leading whitespace + one-or-more `>` blockquote markers, then space(s) */
const QUOTE_MARKER_RE = /^(\s*>+\s+)/;

/**
 * char width of a line's leading list/blockquote marker (whitespace + marker +
 * following space) — what a wrapped continuation should hang-indent by. Returns
 * 0 for a non-list line (a plain paragraph wraps to the margin, which is fine)
 */
export function leadingIndentWidth(line: string): number {
  const m = LIST_MARKER_RE.exec(line) ?? QUOTE_MARKER_RE.exec(line);
  return m ? m[1].length : 0;
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    let pos: number = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const n: number = leadingIndentWidth(line.text);
      if (n > 0) {
        builder.add(line.from, line.from, Decoration.line({
          attributes: { style: `text-indent:-${n}ch;padding-left:calc(8px + ${n}ch)` },
        }));
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

/** the edit-mode hanging-indent extension (recomputes on doc + viewport change) */
export function listHangingIndent(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (v): DecorationSet => v.decorations },
  );
}
