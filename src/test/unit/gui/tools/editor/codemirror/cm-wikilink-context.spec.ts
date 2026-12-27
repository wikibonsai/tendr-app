/**
 * classifyContextTarget — the pure right-click → context-action mapping behind
 * CodeMirrorEditor. Locks the priority order (wikilink → header → caml → yaml),
 * the `#`-strip on headers, the empty-text skips, and `.closest()` membership from a
 * nested click target
 */
import { describe, it, expect } from 'vitest';
import { classifyContextTarget } from '$lib/gui/tools/editor/codemirror/cm-wikilink-events';

/**
 * build `<span class=cls>text<i></i></span>` and return the INNER node (so
 * classify must walk up via closest, as a real click target would)
 */
function targetIn(cls: string, text: string): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = cls;
  wrap.textContent = text;
  const inner = document.createElement('i');
  wrap.appendChild(inner);
  return inner;
}

const noFile = (): string => '';

describe('classifyContextTarget', () => {

  it('maps a wikilink target', () => {
    expect(classifyContextTarget(targetIn('cm-wikilink-target', 'foo'), 3, 4, noFile))
      .toEqual({ type: 'wikilink', text: 'foo', x: 3, y: 4 });
  });

  it('maps a header, stripping the leading # and attaching the owning filename', () => {
    expect(classifyContextTarget(targetIn('cm-wikilink-header', '#Section'), 1, 2, () => 'note'))
      .toEqual({ type: 'header', text: 'Section', filename: 'note', x: 1, y: 2 });
  });

  it('maps a caml key', () => {
    expect(classifyContextTarget(targetIn('cm-caml-key', 'based-on'), 0, 0, noFile))
      .toEqual({ type: 'caml-key', text: 'based-on', x: 0, y: 0 });
  });

  it('maps a yaml key', () => {
    expect(classifyContextTarget(targetIn('cm-yaml-key', 'title'), 0, 0, noFile))
      .toEqual({ type: 'yaml-key', text: 'title', x: 0, y: 0 });
  });

  it('returns null for a non-actionable target', () => {
    expect(classifyContextTarget(targetIn('cm-plain', 'nope'), 0, 0, noFile)).toBeNull();
  });

  it('skips a wikilink with empty text', () => {
    expect(classifyContextTarget(targetIn('cm-wikilink-target', '   '), 0, 0, noFile)).toBeNull();
  });

  it('prefers a wikilink over an enclosing caml key', () => {
    // caml key wraps a wikilink target — the wikilink wins
    const caml = document.createElement('span');
    caml.className = 'cm-caml-key';
    caml.textContent = 'k';
    const link = document.createElement('span');
    link.className = 'cm-wikilink-target';
    link.textContent = 'foo';
    caml.appendChild(link);
    expect(classifyContextTarget(link, 0, 0, noFile)?.type).toBe('wikilink');
  });

  it('only resolves the header filename for a header target', () => {
    let called = 0;
    classifyContextTarget(targetIn('cm-wikilink-target', 'foo'), 0, 0, () => { called++; return 'x'; });
    expect(called).toBe(0);   // wikilink path never asks for the header filename
    classifyContextTarget(targetIn('cm-wikilink-header', '#h'), 0, 0, () => { called++; return 'x'; });
    expect(called).toBe(1);
  });

});
