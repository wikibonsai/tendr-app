/**
 * wikibonsai() decoration plugin — header-level invalid styling:
 * a [[file#header]] whose FILE resolves but whose header matches no indexed heading
 * greys like a file zombie. Classification is injected (isInvalidHeader) and computed
 * from caudex CONTENTS by the wiring — the plugin only consults it for links that
 * carry a fragment and whose file is not already a zombie
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { resolveLanguageExtensions } from '$lib/gui/tools/editor/codemirror/lang/resolve';
import { wikibonsai } from '$lib/gui/tools/editor/codemirror/lang/index';
import type { IsZombieFn, IsInvalidHeaderFn } from '$lib/gui/tools/editor/codemirror/lang/index';

let view: EditorView | null = null;

function mount(doc: string, opts: { isZombie?: IsZombieFn; isInvalidHeader?: IsInvalidHeaderFn; resolveDocType?: (fname: string) => string | undefined }): EditorView {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [...resolveLanguageExtensions('note.md'), wikibonsai(opts)],
    }),
  });
  // nudge a doc change so the decoration build runs over the settled parse tree
  view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
  return view;
}

function invalidTexts(v: EditorView): string[] {
  return Array.from(v.dom.querySelectorAll('.cm-wikilink-invalid')).map((el) => el.textContent ?? '');
}

function doctypeTexts(v: EditorView, slug: string): string {
  return Array.from(v.dom.querySelectorAll(`.doctype__${slug}`)).map((el) => el.textContent ?? '').join('');
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('wikibonsai() — header-level invalid styling', () => {

  it('file zombie: the whole link greys (existing behavior pin)', () => {
    const v = mount('see [[zombie]] here', { isZombie: () => true });
    expect(invalidTexts(v).join('')).toContain('[[zombie]]');
  });

  it('live file + MISSING header: only the FRAGMENT greys (the file part stays live)', () => {
    const v = mount('see [[note#missing sec]] here', {
      isZombie: () => false,
      isInvalidHeader: () => true,
    });
    expect(invalidTexts(v).join('')).toBe('#missing sec');
  });

  it('invalid header + LABEL: the label and target keep the doctype color; only the fragment greys', () => {
    const v = mount('see [[note#missing sec|custom label]] here', {
      isZombie: () => false,
      isInvalidHeader: () => true,
      resolveDocType: () => 'entry',
    });
    expect(invalidTexts(v).join('')).toBe('#missing sec');
    const colored = doctypeTexts(v, 'entry');
    expect(colored).toContain('note');
    expect(colored).toContain('custom label');
    expect(colored).not.toContain('#missing sec');
  });

  it('live file + LIVE header: no invalid styling', () => {
    const v = mount('see [[note#real sec]] here', {
      isZombie: () => false,
      isInvalidHeader: () => false,
    });
    expect(invalidTexts(v)).toEqual([]);
  });

  it('consults isInvalidHeader with the filename and the fragment SANS the # marker', () => {
    const spy = vi.fn(() => false);
    mount('see [[note#some sec]] here', { isZombie: () => false, isInvalidHeader: spy });
    expect(spy).toHaveBeenCalledWith('note', 'some sec');
  });

  it('a link with NO fragment never consults isInvalidHeader', () => {
    const spy = vi.fn(() => true);
    const v = mount('see [[note]] here', { isZombie: () => false, isInvalidHeader: spy });
    expect(spy).not.toHaveBeenCalled();
    expect(invalidTexts(v)).toEqual([]);
  });

});
