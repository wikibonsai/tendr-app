/**
 * teal frontmatter VALUES — parity with caml's `: key :: value` coloring.
 *
 * In caml the value is teal; in a `---` YAML frontmatter block, lang-yaml tags a PLAIN scalar
 * (`title: untitled`) as `tags.content` — the SAME tag as markdown prose — so the shared
 * HighlightStyle can't recolor it without tinting all prose. This ViewPlugin instead marks
 * just the value span of each `key: value` line INSIDE the leading frontmatter, scoped so
 * nothing in the body is touched. (Quoted values are already teal via `tags.string`; marking
 * them again is a no-op color-wise.)
 */
import { EditorView, Decoration, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, Prec } from '@codemirror/state';
import { twine } from '@wikibonsai/synth-core';

/**
 * `key: value` — capture the `key: ` prefix (group 1) so the value (group 2) can be spanned.
 * Requires a space after the colon AND a non-space value, so a blank `key:` matches nothing
 */
const KEY_VALUE = /^(\s*[^:\s][^:]*:[ \t]+)(\S.*?)[ \t]*$/;

/**
 * the [from, to) character ranges of the VALUE of each `key: value` line inside the leading
 * `---` frontmatter block, as twine's `getFrontmatter` reads it: a closed block whose yaml is
 * not one scalar (a `---` / `Title` / `---` block is a rule and a heading; an unclosed or an
 * indented `---` opens nothing). Offsets index into `text` directly (= CM doc positions,
 * since the frontmatter starts at position 0). Empty when there's no frontmatter
 */
export function frontmatterValueRanges(text: string): Array<[number, number]> {
  const front: twine.FrontmatterMatch = twine.getFrontmatter(text);
  if (front.fence !== 'closed') return [];

  const ranges: Array<[number, number]> = [];
  let offset: number = front.start; // the first char of the yaml, past the opening fence line
  // front.text carries each yaml line with its '\n', so the final split piece is empty
  for (const line of front.text.split('\n')) {
    const m: RegExpExecArray | null = KEY_VALUE.exec(line);
    if (m) {
      const from: number = offset + m[1].length;
      const to: number = from + m[2].length;
      if (to > from) ranges.push([from, to]);
    }
    offset += line.length + 1;
  }
  return ranges;
}

const valueMark = Decoration.mark({ class: 'cm-fm-value' });

function frontmatterValueDecos(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const [from, to] of frontmatterValueRanges(view.state.doc.toString())) {
    builder.add(from, to, valueMark);
  }
  return builder.finish();
}

/**
 * `Prec.highest` so this decoration nests INSIDE the syntax-highlight token span — the
 * innermost element's color wins, so the teal beats lang-yaml's `tags.content` (white)
 */
export const frontmatterValueHighlight = Prec.highest(ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = frontmatterValueDecos(view); }
    update(u: ViewUpdate): void {
      // frontmatter lives at the top, so a docChange is the only thing that can move it
      if (u.docChanged) this.decorations = frontmatterValueDecos(u.view);
    }
  },
  { decorations: (v) => v.decorations },
));

/**
 * the teal — same token as caml values (`--wb-syntax-caml-val`). `!important` so it wins the
 * cascade against the syntax-highlight token color regardless of span order
 */
export const frontmatterValueTheme = EditorView.theme({
  '.cm-fm-value': { color: 'var(--wb-syntax-caml-val) !important' },
});
