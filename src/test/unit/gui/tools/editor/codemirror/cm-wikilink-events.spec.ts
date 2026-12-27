import { describe, it, expect, vi } from 'vitest';
import { wikilinkTargetAt, wikilinkRefAt, createWikilinkPointerHandlers } from '$lib/gui/tools/editor/codemirror/cm-wikilink-events';

// wikilinkTargetAt resolves the target filename of the wikilink whose source span
// contains a document position — the scan that was copy-pasted 3× inline in the
// editor's click / hover / context-menu handlers.

describe('wikilinkTargetAt', () => {

  it('returns the target when the position is inside a plain wikilink', () => {
    const doc = 'see [[the-note]] here';
    const pos = doc.indexOf('the-note') + 2;
    expect(wikilinkTargetAt(doc, pos)).toBe('the-note');
  });

  it('returns the file (not the alias) for an aliased wikilink', () => {
    const doc = 'see [[the-note|Display Name]] here';
    const pos = doc.indexOf('Display') ; // over the alias
    expect(wikilinkTargetAt(doc, pos)).toBe('the-note');
  });

  it('returns the file (not the header) for a header wikilink', () => {
    const doc = 'see [[the-note#Section]] here';
    const pos = doc.indexOf('Section');
    expect(wikilinkTargetAt(doc, pos)).toBe('the-note');
  });

  it('resolves embeds (leading !)', () => {
    const doc = 'x ![[the-note]] y';
    const pos = doc.indexOf('the-note') + 1;
    expect(wikilinkTargetAt(doc, pos)).toBe('the-note');
  });

  it('returns null when the position is outside any wikilink', () => {
    const doc = 'see [[the-note]] here';
    expect(wikilinkTargetAt(doc, doc.indexOf('here'))).toBeNull();
    expect(wikilinkTargetAt(doc, 0)).toBeNull();
  });

  it('picks the wikilink whose span contains the position, among several', () => {
    const doc = '[[alpha]] and [[bravo]] and [[charlie]]';
    expect(wikilinkTargetAt(doc, doc.indexOf('bravo') + 1)).toBe('bravo');
    expect(wikilinkTargetAt(doc, doc.indexOf('charlie') + 1)).toBe('charlie');
  });

  it('is inclusive of the span boundaries (the brackets count as inside)', () => {
    const doc = 'x [[note]] y';
    const start = doc.indexOf('[[');
    const end = start + '[[note]]'.length;
    expect(wikilinkTargetAt(doc, start)).toBe('note');
    expect(wikilinkTargetAt(doc, end)).toBe('note');
  });

  it('returns null for an empty document', () => {
    expect(wikilinkTargetAt('', 0)).toBeNull();
  });

});

// wikilinkRefAt is the header-aware sibling: it keeps the `#header` fragment the
// filename-only wikilinkTargetAt drops, so a click/hover can scroll to the section.
describe('wikilinkRefAt', () => {

  it('returns filename + null header for a plain wikilink', () => {
    const doc = 'see [[the-note]] here';
    expect(wikilinkRefAt(doc, doc.indexOf('the-note') + 2)).toEqual({ filename: 'the-note', header: null });
  });

  it('captures the header fragment', () => {
    const doc = 'see [[the-note#Section]] here';
    expect(wikilinkRefAt(doc, doc.indexOf('Section'))).toEqual({ filename: 'the-note', header: 'Section' });
  });

  it('captures a multi-word header', () => {
    const doc = '[[note#Intro Section]]';
    expect(wikilinkRefAt(doc, doc.indexOf('Intro'))).toEqual({ filename: 'note', header: 'Intro Section' });
  });

  it('keeps the header while dropping the alias', () => {
    const doc = 'x [[the-note#Section|Display]] y';
    expect(wikilinkRefAt(doc, doc.indexOf('Section'))).toEqual({ filename: 'the-note', header: 'Section' });
  });

  it('null header for an aliased wikilink with no fragment', () => {
    const doc = 'x [[the-note|Display]] y';
    expect(wikilinkRefAt(doc, doc.indexOf('Display'))).toEqual({ filename: 'the-note', header: null });
  });

  it('resolves a header on an embed (leading !)', () => {
    const doc = 'x ![[the-note#Section]] y';
    expect(wikilinkRefAt(doc, doc.indexOf('the-note') + 1)).toEqual({ filename: 'the-note', header: 'Section' });
  });

  it('returns null outside any wikilink', () => {
    expect(wikilinkRefAt('see [[the-note]] here', 0)).toBeNull();
  });

});

// the click gate: clicking the `#header` FRAGMENT span must follow the link too —
// the fragment is a SIBLING span of the target, so a gate without .cm-wikilink-header
// swallowed clicks on the natural click-point of a (zombie) header link.
describe('domHandlers.click — header-fragment span is a followable click target', () => {

  function clickVia(cls: string): ReturnType<typeof vi.fn> {
    const openByFilename = vi.fn();
    const { domHandlers } = createWikilinkPointerHandlers({ openByFilename });
    const span = document.createElement('span');
    span.className = cls;
    document.body.appendChild(span);
    const doc = 'see [[the-note#missing sec]] here';
    const view = {
      posAtCoords: () => doc.indexOf('missing'),
      state: { doc: { toString: () => doc } },
    } as unknown as Parameters<NonNullable<typeof domHandlers.click>>[1];
    const event = { target: span, clientX: 0, clientY: 0, metaKey: false, ctrlKey: false, preventDefault: () => {} } as unknown as PointerEvent;
    domHandlers.click!(event, view);
    span.remove();
    return openByFilename;
  }

  it('a click landing on the .cm-wikilink-header span follows with the fragment + CREATE intent', () => {
    const open = clickVia('cm-wikilink-header');
    expect(open).toHaveBeenCalledWith('the-note', expect.objectContaining({ header: 'missing sec', createHeader: true }));
  });

  it('a click on the target span follows WITHOUT create intent (open + scroll only)', () => {
    const open = clickVia('cm-wikilink-target');
    expect(open).toHaveBeenCalledWith('the-note', expect.objectContaining({ header: 'missing sec', createHeader: false }));
  });

  it('a click outside any wiki span does nothing', () => {
    const open = clickVia('cm-plain-text');
    expect(open).not.toHaveBeenCalled();
  });

});
