/**
 * cursor-physics DOM tier — the event-handler half live.spec.ts's pure-helper
 * coverage stops short of: widgetClickEntry (math / frontmatter / block
 * proportional landing) and the repeat-skid guard, run through a REAL
 * EditorView in jsdom. Decoration state is asserted via revealField and the
 * selection, never via layout (jsdom does not measure)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { GFM } from '@lezer/markdown';
import { wibomdExtensions } from '$lib/gui/tools/editor/codemirror/lang/constructs';
import { wikirefs, caml } from '$lib/gui/tools/editor/codemirror/lang';
import { revealBundle } from '$lib/gui/tools/editor/live/reveal';
import { cursorBundle, verticalStep } from '$lib/gui/tools/editor/live/cursor';
import { widgetLinks } from '$lib/gui/tools/editor/live/widget-links';

const lang = markdown({
  extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()],
});
const fmLang = yamlFrontmatter({ content: lang });

const render = (mkdn: string): string => `<div class="rendered">${mkdn}</div>`;
const EMBEDS: Record<string, string> = { 'target-note': '# embedded content' };
const embedSource = (fname: string): string | null => EMBEDS[fname] ?? null;

let view: EditorView | null = null;

function mount(doc: string, cursor: number, language: typeof lang = lang, extra: Extension[] = []): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [language, ...revealBundle(render, embedSource), cursorBundle(), ...extra],
    }),
  });
  return view;
}

afterEach(() => {
  // thaw the module-global pointer freeze so one test can't gum up the next
  window.dispatchEvent(new MouseEvent('mouseup'));
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

function mousedownOn(el: Element, clientY: number = 0): MouseEvent {
  const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientY });
  el.dispatchEvent(ev);
  return ev;
}

describe('widgetClickEntry', () => {

  it('clicking inline math drops the cursor just past the opening $', () => {
    const doc = 'text\n'
              + '$a+b$ tail\n';
    const v = mount(doc, 0);
    const mathEl = v.contentDOM.querySelector('.cm-live-math');
    expect(mathEl).not.toBeNull();
    const ev = mousedownOn(mathEl!);
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBe(doc.indexOf('$') + 1);
  });

  it('clicking display math enters past BOTH delimiters', () => {
    const doc = 'text\n'
              + '$$E=mc^2$$\n'
              + '\n'
              + 'tail';
    const v = mount(doc, 0);
    const mathEl = v.contentDOM.querySelector('.cm-live-math-display');
    expect(mathEl).not.toBeNull();
    mousedownOn(mathEl!);
    expect(v.state.selection.main.head).toBe(doc.indexOf('$$') + 2);
  });

  it('clicking the collapsed frontmatter marker lands on the first yaml line', () => {
    const doc = '---\n'
              + 'title: x\n'
              + '---\n'
              + '\n'
              + 'body';
    const v = mount(doc, doc.length - 1, fmLang);
    const fmEl = v.contentDOM.querySelector('.cm-live-frontmatter');
    expect(fmEl).not.toBeNull();
    const ev = mousedownOn(fmEl!);
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBe(doc.indexOf('title')); // line 2 start
  });

  it('clicking a folded caml run lands on its first line (unfolds it)', () => {
    const doc = 'above\n'
              + '\n'
              + ': aa :: one\n'
              + ': bb :: two\n'
              + '\n'
              + 'tail';
    const v = mount(doc, 0);
    const foldEl = v.contentDOM.querySelector('.cm-live-caml-fold');
    expect(foldEl).not.toBeNull();
    const ev = mousedownOn(foldEl!);
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBe(doc.indexOf(': aa'));
    expect(v.contentDOM.querySelector('.cm-live-caml-fold')).toBeNull();
  });

  it('EDGE frontmatter click on a one-line doc clamps to the last line', () => {
    // Math.min(2, doc.lines) guard: a doc that IS one line can't land on line 2
    const doc = 'only';
    const v = mount(doc, 0);
    // no fm widget in this doc — drive the branch through a synthetic marker
    const fake = document.createElement('div');
    fake.className = 'cm-live-frontmatter';
    v.contentDOM.appendChild(fake);
    mousedownOn(fake);
    expect(v.state.selection.main.head).toBe(0); // line 1 from
  });

  it('clicking a callout block lands proportionally (jsdom rect=0 → first quote line end)', () => {
    const doc = '> [!note]\n'
              + '> the body\n'
              + '\n'
              + 'tail';
    const v = mount(doc, doc.length - 1);
    const blockEl = v.contentDOM.querySelector('.cm-live-callout-block');
    expect(blockEl).not.toBeNull();
    const ev = mousedownOn(blockEl!);
    expect(ev.defaultPrevented).toBe(true);
    // rect.height is 0 in jsdom → frac 0 → the block's FIRST source line, at its end
    expect(v.state.selection.main.head).toBe('> [!note]'.length);
  });

  it('clicking an embed render enters the embed line', () => {
    const doc = 'before\n'
              + '![[target-note]]\n'
              + 'after';
    const v = mount(doc, 0);
    const embedEl = v.contentDOM.querySelector('.cm-live-embed');
    expect(embedEl).not.toBeNull();
    mousedownOn(embedEl!);
    const line = v.state.doc.line(2); // the embed source line
    expect(v.state.selection.main.head).toBe(line.to);
  });

  // a plain link inside a rendered widget never navigates the webview
  it('a link inside an embed render opens outside the app (the render stays up after entry)', () => {
    EMBEDS['linked-note'] = '<a id="ext" href="https://example.com">out</a>';
    const doc = 'before\n'
              + '![[linked-note]]\n'
              + 'after';
    const opened = vi.fn();
    const v = mount(doc, 0, lang, [widgetLinks(opened)]);
    const link = v.contentDOM.querySelector('.cm-live-embed a#ext');
    expect(link).not.toBeNull();
    mousedownOn(link!);
    expect(v.state.selection.main.head).toBe(v.state.doc.line(2).to);
    // the embed keeps its render under the revealed source line, so the anchor survives
    // the mousedown and the click lands on it: that click must not follow the href
    const live = v.contentDOM.querySelector('.cm-live-embed a#ext');
    expect(live).not.toBeNull();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    live!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(opened).toHaveBeenCalledWith('https://example.com');
  });

  it('EDGE a wiki link inside an embed render is not sent out of the app', () => {
    EMBEDS['wiki-note'] = '<a id="wl" class="wiki link" data-wiki-fname="other" href="/other">other</a>';
    const doc = 'before\n'
              + '![[wiki-note]]\n'
              + 'after';
    const opened = vi.fn();
    const v = mount(doc, 0, lang, [widgetLinks(opened)]);
    const link = v.contentDOM.querySelector('.cm-live-embed a#wl');
    expect(link).not.toBeNull();
    link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(opened).not.toHaveBeenCalled();
  });

  // a callout swaps its render for source on entry, detaching the anchor before any click
  it('a link inside a callout render enters the callout instead of following the link', () => {
    const doc = '> [!note]\n'
              + '> <a id="ext" href="https://example.com">out</a>\n'
              + '\n'
              + 'tail';
    const v = mount(doc, doc.length - 1);
    const link = v.contentDOM.querySelector('.cm-live-callout-block a#ext');
    expect(link).not.toBeNull();
    const ev = mousedownOn(link!);
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBeLessThan(doc.indexOf('\n\ntail'));
    expect(link!.isConnected).toBe(false);
  });

  it('FAILURE mousedown outside any live widget falls through (selection untouched)', () => {
    const doc = 'plain text\n'
              + 'more';
    const v = mount(doc, 3);
    const lineEl = v.contentDOM.querySelector('.cm-line');
    expect(lineEl).not.toBeNull();
    mousedownOn(lineEl!);
    // our handler declined — CM's NATIVE mouse selection took over (jsdom's
    // zeroed coords resolve past the clicked line), not a widget-entry landing
    expect(v.state.selection.main.head).toBe(doc.indexOf('more'));
  });

});

describe('repeat-skid guard', () => {

  function keydown(v: EditorView, key: string, repeat: boolean, lagMs: number): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, repeat });
    Object.defineProperty(ev, 'timeStamp', { value: performance.now() - lagMs });
    v.contentDOM.dispatchEvent(ev);
    return ev;
  }

  // SUSPECTED BUG (pinned, not blessed): all keymap.of() bindings merge into
  // ONE facet handler positioned at the FIRST keymap in the config — inside
  // `lang` here, ahead of repeatSkidGuard — so the motion keymap consumes a
  // stale ArrowDown repeat before the guard can swallow it.
  it('a STALE queued ArrowDown repeat is NOT swallowed while the motion keymap claims it (guard outrun)', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    const v = mount(doc, 0);
    const ev = keydown(v, 'ArrowDown', true, 500); // sat in the queue 500ms
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBe(doc.indexOf('bravo')); // moved — the skid was not stopped
  });

  it.todo('a stale queued ArrowDown repeat should be swallowed BEFORE the motion keymap moves (ice-skid intent)');

  it('a stale repeat IS swallowed once the keymap declines (non-empty selection)', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    const v = mount(doc, 0);
    v.dispatch({ selection: { anchor: 0, head: 3 } }); // verticalStep declines non-empty selections
    const ev = keydown(v, 'ArrowDown', true, 500);
    expect(ev.defaultPrevented).toBe(true);
    expect(v.state.selection.main.head).toBe(3); // guard ran: stop means stop
  });

  it('a FRESH ArrowDown press moves one line (motion keymap runs)', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    const v = mount(doc, 0);
    keydown(v, 'ArrowDown', false, 0);
    expect(v.state.selection.main.head).toBe(doc.indexOf('bravo'));
  });

  it('a fresh REPEAT (editor keeping up) still moves', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    const v = mount(doc, 0);
    keydown(v, 'ArrowDown', true, 0);
    expect(v.state.selection.main.head).toBe(doc.indexOf('bravo'));
  });

  it('EDGE stale repeats of non-arrow keys pass through untouched', () => {
    const doc = 'alpha\n'
              + 'bravo';
    const v = mount(doc, 0);
    const ev = keydown(v, 'Backspace', true, 500);
    expect(ev.defaultPrevented).toBe(false);
  });

});

describe('verticalStep on a mounted (unmeasured) view', () => {

  it('steps one doc line down and up, entering hidden math bodies', () => {
    const doc = 'above\n'
              + '$$\n'
              + 'E=mc^2\n'
              + '$$\n'
              + 'below';
    const v = mount(doc, doc.indexOf('below'));
    expect(verticalStep(false)(v)).toBe(true); // Up: enters the tex body (last line end)
    expect(v.state.selection.main.head).toBe(doc.indexOf('E=mc^2') + 'E=mc^2'.length);
  });

  it('EDGE at the doc boundary the cursor stays put (CM consumes via a goal-column-only update)', () => {
    const doc = 'only line';
    const v = mount(doc, 0);
    expect(verticalStep(false)(v)).toBe(true);
    expect(v.state.selection.main.head).toBe(0);
  });

  it('EDGE a non-empty selection is not ours (returns false)', () => {
    const doc = 'alpha\n'
              + 'bravo';
    const v = mount(doc, 0);
    v.dispatch({ selection: { anchor: 0, head: 3 } });
    expect(verticalStep(true)(v)).toBe(false);
  });

});
