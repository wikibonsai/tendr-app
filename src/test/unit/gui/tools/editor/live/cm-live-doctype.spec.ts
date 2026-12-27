/**
 * live mode × doctype coloring — mounts the reveal bundle (the live layer that
 * conceals syntax + substitutes title widgets) OVER the wikibonsai() decoration
 * plugin and pins that every rendered link form carries its doctype class:
 *   - plain titled link  → the HtmlTextWidget self-carries `doctype__<slug>`
 *   - labelled link      → the visible alias span rides the decoration's mark
 *   - header link        → raw display, target + fragment ride the mark
 *   - label === target   → no widget (null linkLabel), raw target rides the mark
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { resolveLanguageExtensions } from '$lib/gui/tools/editor/codemirror/lang/resolve';
import { wikibonsai } from '$lib/gui/tools/editor/codemirror/lang/index';
import { revealBundle } from '$lib/gui/tools/editor/live/reveal';
import { liveEditing } from '$lib/gui/tools/editor/live';
import type { WikiTitleInfo } from '$lib/gui/tools/editor/live/constructs';

let view: EditorView | null = null;

function mount(doc: string, linkLabel: ((target: string) => WikiTitleInfo | null) | undefined): EditorView {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        ...resolveLanguageExtensions('note.md'),
        wikibonsai({ isZombie: () => false, resolveDocType: () => 'daily-note' }),
        ...revealBundle(undefined, undefined, linkLabel),
      ],
    }),
  });
  // nudge a doc change so decorations build over the settled parse tree
  view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
  return view;
}

function doctypeText(v: EditorView): string {
  return Array.from(v.dom.querySelectorAll('.doctype__daily-note')).map((el) => el.textContent ?? '').join('');
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('live mode (FULL bundle: inline-preview + tables + reveal) — labelled header link', () => {

  it('INVALID header + label: alias colored AND the dead fragment materializes after it', () => {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: 'cursor parks here\n'
           + '\n'
           + 'see [[note#missing sec|custom label]] here',
        extensions: [
          ...resolveLanguageExtensions('note.md'),
          wikibonsai({ isZombie: () => false, isInvalidHeader: () => true, resolveDocType: () => 'daily-note' }),
          ...liveEditing({ onLinkClick: () => {}, isInvalidHeader: () => true }),
        ],
      }),
    });
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
    expect(doctypeText(view)).toContain('custom label');
    const fragment = view.dom.querySelector('.cm-live-wikiheader');
    expect(fragment?.textContent).toBe('#missing sec');
    expect(fragment?.className).toContain('cm-wikilink-invalid');
    expect(fragment?.className).toContain('cm-wikilink-header');
  });

  it('VALID header + label: no fragment widget — the alias stands alone', () => {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: 'cursor parks here\n'
           + '\n'
           + 'see [[note#real sec|custom label]] here',
        extensions: [
          ...resolveLanguageExtensions('note.md'),
          wikibonsai({ isZombie: () => false, isInvalidHeader: () => false, resolveDocType: () => 'daily-note' }),
          ...liveEditing({ onLinkClick: () => {}, isInvalidHeader: () => false }),
        ],
      }),
    });
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
    expect(view.dom.querySelector('.cm-live-wikiheader')).toBeNull();
    expect(doctypeText(view)).toContain('custom label');
  });

  it('valid header: the visible alias rides the doctype mark', () => {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: 'cursor parks here\n'
           + '\n'
           + 'see [[note#real sec|custom label]] here',
        extensions: [
          ...resolveLanguageExtensions('note.md'),
          wikibonsai({ isZombie: () => false, resolveDocType: () => 'daily-note' }),
          ...liveEditing({ onLinkClick: () => {} }),
        ],
      }),
    });
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
    expect(doctypeText(view)).toContain('custom label');
  });

});

describe('live mode — doctype coloring on every rendered link form', () => {

  it('plain titled link: the title widget carries the doctype class', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note]] here',
      () => ({ label: 'My Title', doctype: 'daily-note' }),
    );
    const widget = v.dom.querySelector('.cm-live-wikititle');
    expect(widget?.textContent).toBe('My Title');
    expect(doctypeText(v)).toContain('My Title');
  });

  it('label === target (null linkLabel): the raw target rides the decoration mark', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note]] here',
      () => null,
    );
    expect(v.dom.querySelector('.cm-live-wikititle')).toBeNull();
    expect(doctypeText(v)).toContain('note');
  });

  it('labelled link: the visible alias rides the decoration mark', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note|custom label]] here',
      () => null,
    );
    expect(doctypeText(v)).toContain('custom label');
  });

  it('labelled HEADER link (valid header): the visible alias rides the mark', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note#real sec|custom label]] here',
      () => null,
    );
    expect(doctypeText(v)).toContain('custom label');
  });

  it('labelled HEADER link (invalid header): alias colored, fragment handling intact', () => {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: 'cursor parks here\n'
           + '\n'
           + 'see [[note#missing sec|custom label]] here',
        extensions: [
          ...resolveLanguageExtensions('note.md'),
          wikibonsai({ isZombie: () => false, isInvalidHeader: () => true, resolveDocType: () => 'daily-note' }),
          ...revealBundle(undefined, undefined, undefined),
        ],
      }),
    });
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
    expect(doctypeText(view)).toContain('custom label');
  });

  it('header link: raw display — target and fragment TEXT ride the decoration mark (the `#` stays grey)', () => {
    const v = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note#real sec]] here',
      () => null,
    );
    const colored = doctypeText(v);
    expect(colored).toContain('note');
    expect(colored).toContain('real sec');
    expect(colored).not.toContain('#');
  });

});
