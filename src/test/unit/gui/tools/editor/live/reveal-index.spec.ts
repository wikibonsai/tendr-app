/**
 * live mode × index changes: the reveal field's rendered link label (the title widget) and
 * embed source are resolved against the caudex index, so it rebuilds on caudexChangedEffect, the signal the
 * wikibonsai() plugin and the header gutter rebuild on. Runs a REAL EditorView in jsdom over
 * the full live stack (lezer + wikibonsai() + liveEditing()) with a mutable index stub, and
 * drives the rename command's order: the target's rename op lands in the index, the linking
 * doc's rewrite syncs in as the editor's minimal change, then the title sync lands
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { wikirefs } from '@wikibonsai/synth-core';

import { resolveLanguageExtensions } from '$lib/gui/tools/editor/codemirror/lang/resolve';
import { wikibonsai, caudexChangedEffect } from '$lib/gui/tools/editor/codemirror/lang';
import { minimalReplaceChange } from '$lib/gui/tools/editor/codemirror/content-sync';
import { liveEditing } from '$lib/gui/tools/editor/live';
import { embedMarkdown } from '$lib/gui/tools/editor/live/embed-source';
import type { WikiTitleInfo } from '$lib/gui/tools/editor/live/constructs';

/** what the index stub knows about one live note */
interface IndexNode { title: string | null; doctype: string }

let view: EditorView | null = null;

afterEach(() => {
  // thaw the module-global pointer flag so one test can't freeze the next
  window.dispatchEvent(new MouseEvent('mouseup'));
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

/** the live stack over `doc`, resolving links against the live `index` the way CodeMirrorEditor does */
function mount(doc: string, index: Map<string, IndexNode>): EditorView {
  const linkLabel = (target: string): WikiTitleInfo | null => {
    const node: IndexNode | undefined = index.get(target);
    if (!node) return null;
    const label: string = wikirefs.getHtmlTextResolver(() => node.title)(target);
    if (label === target) return null;
    return { label, doctype: node.doctype };
  };
  const uriOf = (fname: string): string | null => (index.has(fname) ? `/vault/${fname}` : null);
  const embedSource = (fname: string): string | null => embedMarkdown(fname, uriOf, {});
  const renderMarkdown = (mkdn: string): string => `<figure class="rendered">${mkdn}</figure>`;
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        ...resolveLanguageExtensions('note.md'),
        wikibonsai({
          isZombie: (fname: string): boolean => !index.has(fname),
          resolveDocType: (fname: string): string | undefined => index.get(fname)?.doctype,
        }),
        ...liveEditing({ onLinkClick: () => {}, linkLabel, embedSource, renderMarkdown }),
      ],
    }),
  });
  // nudge a doc change so decorations build over the settled parse tree
  view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } });
  return view;
}

/** the index learned something: what the caudex revision effect dispatches into the editor */
const indexChanged = (v: EditorView): void => { v.dispatch({ effects: caudexChangedEffect.of(null) }); };

/** the open doc follows a disk rewrite: the content-sync effect's minimal change */
function syncDoc(v: EditorView, incoming: string): void {
  const change: { from: number; to: number; insert: string } | null = minimalReplaceChange(v.state.doc.toString(), incoming);
  if (change === null) throw new Error('syncDoc: the incoming text equals the doc');
  v.dispatch({ changes: change });
}

/** the rendered embed widget, or null when the raw source shows */
const embedWidget = (v: EditorView): HTMLElement | null => v.dom.querySelector<HTMLElement>('.cm-live-embed');

/** the rendered title widget, or null when the raw target shows */
const titleWidget = (v: EditorView): HTMLElement | null => v.dom.querySelector<HTMLElement>('.cm-live-wikititle');

/** the visible text of the link's line, widgets included */
const lineText = (v: EditorView, n: number): string => v.dom.querySelectorAll('.cm-line')[n - 1]?.textContent ?? '';

const pressPointer = (v: EditorView): void => { v.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); };
const releasePointer = (): void => { window.dispatchEvent(new MouseEvent('mouseup')); };

describe('live mode — the rendered link follows the index', () => {

  it('a rename: the target renamed in the index, the doc rewritten, the title synced → the link renders the new title, resolved', () => {
    const index: Map<string, IndexNode> = new Map([['link-target', { title: 'Link Target', doctype: 'note' }]]);
    const v: EditorView = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[link-target]] here',
      index,
    );
    expect(titleWidget(v)?.textContent).toBe('Link Target');

    // the rename op: the index knows the note under its new name only
    index.delete('link-target');
    index.set('link-target-r', { title: 'Link Target', doctype: 'note' });
    indexChanged(v);
    // the linking doc's rewrite: reindexed, then synced into the editor
    indexChanged(v);
    syncDoc(v, v.state.doc.toString().replace('[[link-target]]', '[[link-target-r]]'));
    // the renamed note's title sync
    index.set('link-target-r', { title: 'Link Target R', doctype: 'note' });
    indexChanged(v);

    const widget: HTMLElement | null = titleWidget(v);
    expect(widget?.textContent).toBe('Link Target R');
    expect(widget?.className).toContain('doctype__note');
    expect(widget?.closest('.cm-wikilink-invalid')).toBeNull();
    expect(lineText(v, 3)).toBe('see Link Target R here ');
  });

  it('a title edit elsewhere re-renders the label without a doc change', () => {
    const index: Map<string, IndexNode> = new Map([['note', { title: 'Old Title', doctype: 'note' }]]);
    const v: EditorView = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note]] here',
      index,
    );
    expect(titleWidget(v)?.textContent).toBe('Old Title');

    index.set('note', { title: 'New Title', doctype: 'note' });
    indexChanged(v);

    expect(titleWidget(v)?.textContent).toBe('New Title');
  });

  it('EDGE a target renamed away sheds its title widget: the raw target shows until the doc follows', () => {
    const index: Map<string, IndexNode> = new Map([['link-target', { title: 'Link Target', doctype: 'note' }]]);
    const v: EditorView = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[link-target]] here',
      index,
    );
    expect(titleWidget(v)?.textContent).toBe('Link Target');

    index.delete('link-target');
    index.set('link-target-r', { title: 'Link Target', doctype: 'note' });
    indexChanged(v);

    expect(titleWidget(v)).toBeNull();
    expect(lineText(v, 3)).toBe('see link-target here ');
  });

  it('a restored tab mounted before the index is ready renders its embed once the index arrives, with no focus or selection move', () => {
    const index: Map<string, IndexNode> = new Map();
    const v: EditorView = mount(
      'cursor parks here\n'
    + '\n'
    + '![[finder-image.png]]',
      index,
    );
    expect(embedWidget(v)).toBeNull();
    expect(lineText(v, 3)).toBe('![[finder-image.png]] ');
    const selection: EditorState['selection'] = v.state.selection;

    index.set('finder-image.png', { title: null, doctype: 'media' });
    indexChanged(v);

    expect(v.hasFocus).toBe(false);
    expect(v.state.selection.eq(selection)).toBe(true);
    expect(embedWidget(v)?.textContent).toContain('![[finder-image.png]]');
  });

  it('EDGE an index change while the pointer is held waits for the thaw', () => {
    const index: Map<string, IndexNode> = new Map([['note', { title: 'Old Title', doctype: 'note' }]]);
    const v: EditorView = mount(
      'cursor parks here\n'
    + '\n'
    + 'see [[note]] here',
      index,
    );
    pressPointer(v);
    index.set('note', { title: 'New Title', doctype: 'note' });
    indexChanged(v);
    expect(titleWidget(v)?.textContent).toBe('Old Title');

    releasePointer();
    expect(titleWidget(v)?.textContent).toBe('New Title');
  });

});
