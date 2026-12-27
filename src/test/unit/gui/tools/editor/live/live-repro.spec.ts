/**
 * a LONG labelled wikilink keeps its doctype/zombie marks in live mode. Live-mode
 * conceals are EXCLUDED from view.visibleRanges, so a walk per visible range would let
 * the concealed `[[target#header|` head (large enough that CM splits rather than
 * coalesces the gap) swallow the Target/Header nodes and skip classifying the visible
 * alias. The build walks ONE span across the visible region, gaps included
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { resolveLanguageExtensions } from '$lib/gui/tools/editor/codemirror/lang/resolve';
import { wikibonsai } from '$lib/gui/tools/editor/codemirror/lang/index';
import { liveEditing } from '$lib/gui/tools/editor/live';

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('live mode — long labelled wikilink (concealed head splits visibleRanges)', () => {

  function mount(doc: string): EditorView {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        extensions: [
          ...resolveLanguageExtensions('read.md'),
          wikibonsai({ isZombie: () => false, isInvalidHeader: (_f, h) => h === 'asdf', resolveDocType: () => 'book' }),
          ...liveEditing({ onLinkClick: () => {}, isInvalidHeader: (_f, h) => h === 'asdf' }),
        ],
      }),
    });
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
    return view;
  }

  function doctypeText(v: EditorView): string {
    return Array.from(v.dom.querySelectorAll('.doctype__book')).map((el) => el.textContent ?? '').join('');
  }

  it('invalid header + label (the read.md line): label colored, dead fragment materialized', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + '[[bk.how-to-read-a-book#asdf|label]]',
    );
    expect(doctypeText(v)).toContain('label');
    const fragment = v.dom.querySelector('.cm-live-wikiheader');
    expect(fragment?.textContent).toBe('#asdf');
    expect(fragment?.className).toContain('cm-wikilink-invalid');
    // the label keeps its click/hover gate class
    expect(v.dom.querySelector('.cm-wikilink-label')?.textContent).toBe('label');
  });

  it('valid header, long dotted name, unlabelled: target + fragment colored', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + '[[bk.how-to-read-a-book#chapter-1-the-activity-and-art-of-reading]]',
    );
    const colored = doctypeText(v);
    expect(colored).toContain('bk.how-to-read-a-book');
    // the header TEXT rides the doctype color; the `#` marker stays grey
    expect(colored).toContain('chapter-1-the-activity-and-art-of-reading');
    expect(colored).not.toContain('#');
  });

  it('valid header + label, long name: alias colored, no fragment widget', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + '[[bk.how-to-read-a-book#real-header|label]]',
    );
    expect(doctypeText(v)).toContain('label');
    expect(v.dom.querySelector('.cm-live-wikiheader')).toBeNull();
  });

});
