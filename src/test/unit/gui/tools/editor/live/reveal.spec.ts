/**
 * reveal-engine freeze tier — the mouse-release FREEZE live.spec.ts's pure
 * decoration assertions never touch: while the pointer is down the field must
 * NOT rebuild (text can't shift under the mouse), doc changes map the frozen
 * set, and mouseup thaws with the scroll-pinned rebuild. Runs a REAL
 * EditorView in jsdom; decorations are read off revealField, geometry is
 * stubbed per-test (jsdom does not measure)
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { wibomdExtensions } from '$lib/gui/tools/editor/codemirror/lang/constructs';
import { wikirefs, caml } from '$lib/gui/tools/editor/codemirror/lang';
import { revealBundle, revealField } from '$lib/gui/tools/editor/live/reveal';

const lang = markdown({
  extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()],
});

const render = (mkdn: string): string => `<div class="rendered">${mkdn}</div>`;
const embedSource = (): string | null => null;

// math on line 2, cursor starts on line 1
const DOC = 'text\n'
          + '$a+b$ tail\n';

let view: EditorView | null = null;

function mount(doc: string = DOC, cursor: number = 0): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource)],
    }),
  });
  return view;
}

afterEach(() => {
  // thaw the module-global pointer flag so one test can't freeze the next
  window.dispatchEvent(new MouseEvent('mouseup'));
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

function mathRanges(v: EditorView): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  v.state.field(revealField).between(0, v.state.doc.length, (from, to, deco) => {
    if (deco.spec.widget?.constructor?.name === 'MathWidget') out.push({ from, to });
  });
  return out;
}

const pressPointer = (v: EditorView): void => { v.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); };
const releasePointer = (): void => { window.dispatchEvent(new MouseEvent('mouseup')); };

describe('pointer freeze', () => {

  it('selection moves while the pointer is held do NOT rebuild (widget survives its own reveal)', () => {
    const v = mount();
    expect(mathRanges(v).length).toBe(1);
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } }); // onto the math line
    // unfrozen this rebuild would reveal the line and drop the widget
    expect(mathRanges(v).length).toBe(1);
  });

  it('doc changes while frozen MAP the stale set instead of rebuilding', () => {
    const v = mount();
    const before = mathRanges(v)[0];
    pressPointer(v);
    v.dispatch({ changes: { from: 0, insert: 'XX' } });
    const after = mathRanges(v)[0];
    expect(after.from).toBe(before.from + 2);
    expect(after.to).toBe(before.to + 2);
  });

  it('mouseup thaws: the rebuild runs and the revealed line sheds its widget', () => {
    const v = mount();
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    expect(mathRanges(v).length).toBe(1); // still frozen
    releasePointer();
    expect(mathRanges(v).length).toBe(0); // thaw rebuilt against the cursor line
  });

  it('EDGE a stray mouseup with no prior mousedown is a no-op', () => {
    const v = mount();
    const before = mathRanges(v);
    releasePointer();
    expect(mathRanges(v)).toEqual(before);
  });

  it('EDGE selection moves with the pointer UP rebuild immediately (no freeze leak)', () => {
    const v = mount();
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    expect(mathRanges(v).length).toBe(0);
  });

});

describe('scroll-pinned thaw', () => {

  type Coords = { top: number; bottom: number; left: number; right: number } | null;
  const at = (top: number): Coords => ({ top, bottom: top + 10, left: 0, right: 5 });
  const stubCoords = (v: EditorView, impl: () => Coords): void => {
    (v as unknown as { coordsAtPos: () => Coords }).coordsAtPos = impl;
  };
  const afterRaf = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  it('pins the cursor screen-Y across the thaw rebuild (scrollTop compensates)', async () => {
    const v = mount();
    const coords = vi.fn<() => Coords>().mockReturnValueOnce(at(100)).mockReturnValue(at(140));
    stubCoords(v, coords);
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    releasePointer();
    await afterRaf();
    expect(v.scrollDOM.scrollTop).toBe(40); // afterTop 140 - beforeTop 100
  });

  it('FAILURE geometry unavailable before the thaw (coordsAtPos throws): rebuild still runs, no pin', async () => {
    const v = mount();
    stubCoords(v, () => { throw new Error('unmeasured'); });
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    releasePointer();
    await afterRaf();
    expect(mathRanges(v).length).toBe(0);   // thaw rebuilt
    expect(v.scrollDOM.scrollTop).toBe(0);  // no compensation attempted
  });

  it('FAILURE geometry gone AFTER the thaw (rAF read returns null): scroll untouched', async () => {
    const v = mount();
    const coords = vi.fn<() => Coords>().mockReturnValueOnce(at(100)).mockReturnValue(null);
    stubCoords(v, coords);
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    releasePointer();
    await afterRaf();
    expect(v.scrollDOM.scrollTop).toBe(0);
  });

  it('FAILURE view torn down before the rAF read (throws): suppressed, no crash', async () => {
    const v = mount();
    const coords = vi.fn<() => Coords>()
                     .mockReturnValueOnce(at(100))
                     .mockImplementation(() => { throw new Error('view gone'); });
    stubCoords(v, coords);
    pressPointer(v);
    v.dispatch({ selection: { anchor: DOC.indexOf('a+b') } });
    releasePointer();
    await afterRaf();
    expect(coords.mock.calls.length).toBeGreaterThanOrEqual(2); // the rAF read ran and threw
    expect(v.scrollDOM.scrollTop).toBe(0);
  });

});
