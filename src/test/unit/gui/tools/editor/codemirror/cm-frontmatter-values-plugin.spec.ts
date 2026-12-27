/**
 * frontmatterValueHighlight — the ViewPlugin over frontmatterValueRanges (the
 * pure range scan is covered in cm-frontmatter-values.spec.ts). Locks: the
 * value spans render as `.cm-fm-value` marks in a real view, decorations follow
 * doc changes (the docChanged branch), and a selection-only update leaves them
 * alone. Plus a few pure edge pins (single-line doc, indented keys, trailing
 * whitespace trim)
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  frontmatterValueHighlight,
  frontmatterValueTheme,
  frontmatterValueRanges,
} from '$lib/gui/tools/editor/codemirror/cm-frontmatter-values';

let view: EditorView | null = null;

function mount(doc: string): EditorView {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [frontmatterValueHighlight, frontmatterValueTheme],
    }),
  });
  return view;
}

function markTexts(v: EditorView): string[] {
  return Array.from(v.dom.querySelectorAll('.cm-fm-value')).map((el) => el.textContent ?? '');
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('frontmatterValueHighlight (plugin)', () => {

  it('marks each frontmatter value span in the rendered view', () => {
    const v = mount(
      '---\n'
    + 'title: untitled\n'
    + 'id: abc123\n'
    + '---\n'
    + '\n'
    + 'body: not frontmatter',
    );
    expect(markTexts(v)).toEqual(['untitled', 'abc123']);
  });

  it('renders no marks when there is no leading frontmatter', () => {
    const v = mount(
      '# Heading\n'
    + '\n'
    + 'title: not fm\n',
    );
    expect(markTexts(v)).toEqual([]);
  });

  it('recomputes on a doc change (value edit shows in the marks)', () => {
    const v = mount(
      '---\n'
    + 'title: old\n'
    + '---\n'
    + 'body',
    );
    expect(markTexts(v)).toEqual(['old']);
    const from = v.state.doc.toString().indexOf('old');
    v.dispatch({ changes: { from, to: from + 3, insert: 'brand-new' } });
    expect(markTexts(v)).toEqual(['brand-new']);
  });

  it('drops all marks when the closing fence is deleted (frontmatter dissolves)', () => {
    const doc = '---\n'
              + 'title: x\n'
              + '---\n'
              + 'body';
    const v = mount(doc);
    expect(markTexts(v)).toEqual(['x']);
    const fence = doc.lastIndexOf('---');
    v.dispatch({ changes: { from: fence, to: fence + 3 } });
    expect(markTexts(v)).toEqual([]);
  });

  it('a selection-only update leaves the marks untouched', () => {
    const v = mount(
      '---\n'
    + 'title: keep\n'
    + '---\n'
    + 'body',
    );
    v.dispatch({ selection: { anchor: 2 } });
    expect(markTexts(v)).toEqual(['keep']);
  });

});

describe('frontmatterValueRanges (edge pins)', () => {

  it('a single-line doc can have no frontmatter', () => {
    expect(frontmatterValueRanges('---')).toEqual([]);
    expect(frontmatterValueRanges('')).toEqual([]);
  });

  it('an immediately-closed empty frontmatter yields no ranges', () => {
    expect(frontmatterValueRanges(
      '---\n'
    + '---\n',
    )).toEqual([]);
  });

  it('trims trailing whitespace off the value span', () => {
    const text = '---\n'
               + 'title: hi   \n'
               + '---\n';
    const [[from, to]] = frontmatterValueRanges(text);
    expect(text.slice(from, to)).toBe('hi');
  });

  it('an indented key still matches (leading whitespace is part of the prefix)', () => {
    const text = '---\n'
               + '  title: deep\n'
               + '---\n';
    const [[from, to]] = frontmatterValueRanges(text);
    expect(text.slice(from, to)).toBe('deep');
  });

});
