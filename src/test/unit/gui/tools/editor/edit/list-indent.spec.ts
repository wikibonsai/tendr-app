/**
 * tests for the edit-mode list hanging-indent measurement.
 *
 * `leadingIndentWidth(line)` returns the char width of a line's leading list /
 * blockquote marker (whitespace + bullet/number + the space after it) — the
 * amount a wrapped continuation should hang-indent so it never wraps to the LEFT
 * of the bullet. Non-list lines return 0 (plain paragraphs wrap to the margin,
 * which is correct). Monospace content → char count doubles as the `ch` indent
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import { leadingIndentWidth, listHangingIndent } from '$lib/gui/tools/editor/edit/list-indent';

/**
 * mount a view with the hanging-indent plugin; keep the plugin ref so its
 * decoration set can be read live (no DOM-layout dependency)
 */
function mountWithIndent(doc: string): { view: EditorView; plugin: ReturnType<typeof listHangingIndent> } {
  const plugin = listHangingIndent();
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [plugin] }),
    parent: document.body,
  });
  return { view, plugin };
}

/** the per-line indent styles the plugin currently emits, in document order */
function stylesOf(view: EditorView, plugin: ReturnType<typeof listHangingIndent>): string[] {
  const value = view.plugin(plugin as Parameters<typeof view.plugin>[0]) as { decorations: DecorationSet } | null;
  const decos: DecorationSet = value?.decorations ?? Decoration.none;
  const out: string[] = [];
  decos.between(0, view.state.doc.length, (_from, _to, deco) => {
    const style = (deco.spec as { attributes?: { style?: string } }).attributes?.style;
    if (style) out.push(style);
  });
  return out;
}

describe('list-indent', () => {

  describe('leadingIndentWidth; unordered bullets', () => {

    it.each(['- item', '* item', '+ item'])('measures "%s" as 2 (marker + space)', (line) => {
      expect(leadingIndentWidth(line)).toBe(2);
    });

    it('includes leading whitespace for nested items', () => {
      expect(leadingIndentWidth('  - nested')).toBe(4);
      expect(leadingIndentWidth('    - deeper')).toBe(6);
    });

    it('measures a task item under its bullet (the `[ ]` is content)', () => {
      expect(leadingIndentWidth('- [ ] task')).toBe(2);
    });

  });

  describe('leadingIndentWidth; ordered lists', () => {

    it('measures single-digit markers', () => {
      expect(leadingIndentWidth('1. item')).toBe(3);
      expect(leadingIndentWidth('1) item')).toBe(3);
    });

    it('measures multi-digit markers', () => {
      expect(leadingIndentWidth('10. item')).toBe(4);
      expect(leadingIndentWidth('123. item')).toBe(5);
    });

  });

  describe('leadingIndentWidth; blockquotes', () => {

    it('measures a blockquote marker', () => {
      expect(leadingIndentWidth('> quote')).toBe(2);
    });

    it('measures nested blockquotes', () => {
      expect(leadingIndentWidth('>> deep')).toBe(3);
    });

  });

  describe('leadingIndentWidth; non-list lines return 0', () => {

    it.each(['plain text', '', '   ', 'not-a-list', '-nospace', 'a - b'])('"%s" -> 0', (line) => {
      expect(leadingIndentWidth(line)).toBe(0);
    });

  });

  describe('listHangingIndent; decorations (success path)', () => {

    it('decorates a bullet line with the matching text-indent + padding', () => {
      const { view, plugin } = mountWithIndent('- item');
      expect(stylesOf(view, plugin)).toEqual(['text-indent:-2ch;padding-left:calc(8px + 2ch)']);
      view.destroy();
    });

    it('decorates ordered + nested markers by their measured width', () => {
      const { view, plugin } = mountWithIndent(
        '10. item\n'
      + '  - nested',
      );
      expect(stylesOf(view, plugin)).toEqual([
        'text-indent:-4ch;padding-left:calc(8px + 4ch)',   // "10. " = 4
        'text-indent:-4ch;padding-left:calc(8px + 4ch)',   // "  - " = 2 ws + "- " = 4
      ]);
      view.destroy();
    });

  });

  describe('listHangingIndent; decorations (edge + empty)', () => {

    it('decorates only the list lines in a mixed document', () => {
      const { view, plugin } = mountWithIndent(
        'para one\n'
      + '- a\n'
      + 'plain\n'
      + '1. b',
      );
      expect(stylesOf(view, plugin)).toEqual([
        'text-indent:-2ch;padding-left:calc(8px + 2ch)',   // "- a"
        'text-indent:-3ch;padding-left:calc(8px + 3ch)',   // "1. b"
      ]);
      view.destroy();
    });

    it('produces no decorations for a document with no list lines', () => {
      const { view, plugin } = mountWithIndent(
        'just\n'
      + 'two plain lines',
      );
      expect(stylesOf(view, plugin)).toEqual([]);
      view.destroy();
    });

    it('produces no decorations for an empty document', () => {
      const { view, plugin } = mountWithIndent('');
      expect(stylesOf(view, plugin)).toEqual([]);
      view.destroy();
    });

  });

  describe('listHangingIndent; recompute on doc change', () => {

    it('adds a decoration when a plain line becomes a list item', () => {
      const { view, plugin } = mountWithIndent('plain');
      expect(stylesOf(view, plugin)).toEqual([]);                 // plain: none
      view.dispatch({ changes: { from: 0, insert: '- ' } });     // -> "- plain"
      expect(stylesOf(view, plugin)).toEqual(['text-indent:-2ch;padding-left:calc(8px + 2ch)']);
      view.destroy();
    });

    it('drops the decoration when the marker is removed', () => {
      const { view, plugin } = mountWithIndent('- item');
      expect(stylesOf(view, plugin)).toHaveLength(1);
      view.dispatch({ changes: { from: 0, to: 2, insert: '' } });  // strip "- "
      expect(stylesOf(view, plugin)).toEqual([]);
      view.destroy();
    });

  });

});
