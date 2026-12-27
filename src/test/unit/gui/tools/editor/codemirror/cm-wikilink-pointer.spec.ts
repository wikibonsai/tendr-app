/**
 * createWikilinkPointerHandlers — the click / hover / context-menu / mouseout
 * handler factory (the pure hit-test wikilinkTargetAt and classifyContextTarget
 * are covered in cm-wikilink-events.spec.ts / cm-wikilink-context.spec.ts).
 * Real DOM elements drive the `.closest()` walks; the view is a stub exposing
 * only what the handlers read (posAtCoords + doc text), so the miss branches
 * (no hit position, no wikilink at the position) are forced directly
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import type { EditorView } from '@codemirror/view';
import {
  classifyContextTarget,
  createWikilinkPointerHandlers,
  type WikilinkPointerDeps,
  type EditorContextAction,
  type HoverDetail,
} from '$lib/gui/tools/editor/codemirror/cm-wikilink-events';

const DOC = 'see [[the-note]] here';
const POS_IN_LINK = DOC.indexOf('the-note') + 2;

function stubEditorView(doc: string = DOC, pos: number | null = POS_IN_LINK): EditorView {
  return {
    posAtCoords: vi.fn((): number | null => pos),
    state: { doc: {
      toString: (): string => doc,
      // 1-indexed line number of a position (newline count before it + 1)
      lineAt: (p: number): { number: number } => ({ number: doc.slice(0, Math.max(0, p)).split('\n').length }),
    } },
  } as unknown as EditorView;
}

/**
 * `<span class=cls><i/></span>` appended to the body; the INNER node is the
 * event target, so handlers must walk up via closest()
 */
function targetIn(cls: string, attrs: Record<string, string> = {}): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = cls;
  for (const [k, v] of Object.entries(attrs)) wrap.setAttribute(k, v);
  const inner = document.createElement('i');
  wrap.appendChild(inner);
  document.body.appendChild(wrap);
  return inner;
}

interface FakeMouseEventInit {
  target: HTMLElement;
  relatedTarget?: HTMLElement | null;
  metaKey?: boolean;
  ctrlKey?: boolean;
}

// click and contextmenu handlers take a PointerEvent; the spies stand in for the event methods
interface FakePointerEvent extends PointerEvent {
  preventDefault: Mock<() => void>;
  stopPropagation: Mock<() => void>;
}

function mouseEvent(init: FakeMouseEventInit): FakePointerEvent {
  return {
    target: init.target,
    relatedTarget: init.relatedTarget ?? null,
    clientX: 10,
    clientY: 20,
    metaKey: init.metaKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as FakePointerEvent;
}

describe('createWikilinkPointerHandlers', () => {

  let openByFilename: ReturnType<typeof vi.fn>;
  let onhover: ReturnType<typeof vi.fn>;
  let oncontextaction: ReturnType<typeof vi.fn>;

  function handlers(deps: Partial<WikilinkPointerDeps> = {}) {
    return createWikilinkPointerHandlers({
      openByFilename: openByFilename as unknown as WikilinkPointerDeps['openByFilename'],
      onhover: onhover as unknown as (d: HoverDetail | null) => void,
      oncontextaction: oncontextaction as unknown as (a: EditorContextAction) => void,
      ...deps,
    });
  }

  beforeEach(() => {
    openByFilename = vi.fn();
    onhover = vi.fn();
    oncontextaction = vi.fn();
  });

  afterEach(() => { document.body.innerHTML = ''; });

  describe('click', () => {

    it('follows a wikilink: dismisses the hover, opens the file, consumes the event', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      expect(domHandlers.click!(event, stubEditorView())).toBe(true);
      expect(onhover).toHaveBeenCalledWith(null);
      expect(openByFilename).toHaveBeenCalledWith('the-note', { newTab: false, header: null, createHeader: false });
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('threads the #header fragment through to openByFilename', () => {
      const { domHandlers } = handlers();
      const hdoc = 'see [[the-note#Section]] here';
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      domHandlers.click!(event, stubEditorView(hdoc, hdoc.indexOf('Section')));
      expect(openByFilename).toHaveBeenCalledWith('the-note', { newTab: false, header: 'Section', createHeader: false });
    });

    it('cmd/ctrl-click forces a new tab', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikiembed'), metaKey: true });
      domHandlers.click!(event, stubEditorView());
      expect(openByFilename).toHaveBeenCalledWith('the-note', { newTab: true, header: null, createHeader: false });
    });

    it('declines a click outside the wiki selectors', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-plain') });
      expect(domHandlers.click!(event, stubEditorView())).toBe(false);
      expect(openByFilename).not.toHaveBeenCalled();
    });

    it('declines when the view has no position for the coords', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      expect(domHandlers.click!(event, stubEditorView(DOC, null))).toBe(false);
      expect(openByFilename).not.toHaveBeenCalled();
    });

    it('declines when the position is not inside any wikilink', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      expect(domHandlers.click!(event, stubEditorView(DOC, 0))).toBe(false);
      expect(openByFilename).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

  });

  describe('mouseover (hover preview)', () => {

    it('fires the hover detail for a wikilink under the pointer', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      expect(domHandlers.mouseover!(event, stubEditorView())).toBe(false);
      expect(onhover).toHaveBeenCalledWith({ filename: 'the-note', header: null, x: 10, y: 20 });
    });

    it('threads the #header fragment into the hover detail', () => {
      const { domHandlers } = handlers();
      const hdoc = 'see [[the-note#Section]] here';
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      domHandlers.mouseover!(event, stubEditorView(hdoc, hdoc.indexOf('Section')));
      expect(onhover).toHaveBeenCalledWith({ filename: 'the-note', header: 'Section', x: 10, y: 20 });
    });

    it('table-cell wikilinks preview via the data attr without a doc hit-test', () => {
      const { domHandlers } = handlers();
      const view = stubEditorView();
      const event = mouseEvent({ target: targetIn('cell', { 'data-wiki-fname': 'cell-note' }) });
      domHandlers.mouseover!(event, view);
      expect(onhover).toHaveBeenCalledWith({ filename: 'cell-note', x: 10, y: 20 });
      expect(view.posAtCoords).not.toHaveBeenCalled();
    });

    it('a cell link with an EMPTY data attr fires nothing', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cell', { 'data-wiki-fname': '' }) });
      domHandlers.mouseover!(event, stubEditorView());
      expect(onhover).not.toHaveBeenCalled();
    });

    it('no hover for a non-wiki target / a missing position / a non-link position', () => {
      const { domHandlers } = handlers();
      domHandlers.mouseover!(mouseEvent({ target: targetIn('cm-plain') }), stubEditorView());
      domHandlers.mouseover!(mouseEvent({ target: targetIn('cm-wikilink-target') }), stubEditorView(DOC, null));
      domHandlers.mouseover!(mouseEvent({ target: targetIn('cm-wikilink-target') }), stubEditorView(DOC, 0));
      expect(onhover).not.toHaveBeenCalled();
    });

    it('survives an absent onhover callback', () => {
      const { domHandlers } = handlers({ onhover: undefined });
      const event = mouseEvent({ target: targetIn('cm-wikilink-target') });
      expect(() => domHandlers.mouseover!(event, stubEditorView())).not.toThrow();
    });

  });

  describe('contextmenu', () => {

    it('classifies a wikilink target and consumes the event', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-target');
      target.parentElement!.insertBefore(document.createTextNode('the-note'), target);
      const event = mouseEvent({ target });
      expect(domHandlers.contextmenu!(event, stubEditorView())).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'wikilink', text: 'the-note', x: 10, y: 20 });
    });

    it('dismisses any open hover preview when right-clicking a wikiref', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-target');
      target.parentElement!.insertBefore(document.createTextNode('the-note'), target);
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView());
      expect(onhover).toHaveBeenCalledWith(null);
    });

    it('dismisses the hover even when the target is not actionable', () => {
      const { domHandlers } = handlers();
      domHandlers.contextmenu!(mouseEvent({ target: targetIn('cm-plain') }), stubEditorView());
      expect(onhover).toHaveBeenCalledWith(null);
    });

    it('resolves the owning filename for a header via the doc hit-test', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-header');
      target.parentElement!.insertBefore(document.createTextNode('#Section'), target);
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView('see [[the-note#Section]]', 8));
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'header', text: 'Section', filename: 'the-note', x: 10, y: 20 });
    });

    it('reads the FULL header fragment from the doc, not a partial DOM span', () => {
      const { domHandlers } = handlers();
      // the clicked span's text is only part of the header ('#sec'), but the doc carries
      // the whole thing — the rename must get the full verbatim text (bug: re-renaming a
      // multi-word header showed only one word)
      const target = targetIn('cm-wikilink-header');
      target.parentElement!.insertBefore(document.createTextNode('#sec'), target);
      const hdoc = 'see [[the-note#my long sec]] here';
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView(hdoc, hdoc.indexOf('long')));
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'header', text: 'my long sec', filename: 'the-note', x: 10, y: 20 });
    });

    it('renames a wikilink by its doc filename, not the displayed DOM label', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-target');
      target.parentElement!.insertBefore(document.createTextNode('My Title'), target); // title-display label
      const hdoc = 'see [[the-note]] here';
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView(hdoc, hdoc.indexOf('the-note')));
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'wikilink', text: 'the-note', x: 10, y: 20 });
    });

    it('header filename falls back to empty when the coords hit no position', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-header');
      target.parentElement!.insertBefore(document.createTextNode('#Section'), target);
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView(DOC, null));
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'header', text: 'Section', filename: '', x: 10, y: 20 });
    });

    it('declines a non-actionable target (no preventDefault)', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-plain') });
      expect(domHandlers.contextmenu!(event, stubEditorView())).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('empty header / caml / yaml text falls through to null (classify edge pins)', () => {
      // a bare '#' header strips to empty → skipped; empty keys likewise
      const header = targetIn('cm-wikilink-header');
      header.parentElement!.insertBefore(document.createTextNode('#'), header);
      expect(classifyContextTarget(header, 0, 0, () => 'x')).toBeNull();
      expect(classifyContextTarget(targetIn('cm-caml-key'), 0, 0, () => 'x')).toBeNull();
      expect(classifyContextTarget(targetIn('cm-yaml-key'), 0, 0, () => 'x')).toBeNull();
    });

    it('header filename is empty when the position is valid but not inside a wikilink', () => {
      const { domHandlers } = handlers();
      const target = targetIn('cm-wikilink-header');
      target.parentElement!.insertBefore(document.createTextNode('#Section'), target);
      domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView('no links here', 3));
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'header', text: 'Section', filename: '', x: 10, y: 20 });
    });

    it('classifies an actual `# heading` LINE (fallback past the DOM selectors)', () => {
      const { domHandlers } = handlers({ getFilename: () => 'note' });
      const hdoc = '# Title\n'
                 + '\n'
                 + '## My Header\n'
                 + '\n'
                 + 'body';
      const event = mouseEvent({ target: targetIn('cm-plain') });
      expect(domHandlers.contextmenu!(event, stubEditorView(hdoc, hdoc.indexOf('My Header')))).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(oncontextaction).toHaveBeenCalledWith({ type: 'header', text: 'My Header', filename: 'note', x: 10, y: 20 });
    });

    it('does NOT treat a `#` inside a code fence as a heading', () => {
      const { domHandlers } = handlers({ getFilename: () => 'note' });
      const fenced = '```\n'
                   + '## Not A Header\n'
                   + '```\n';
      const event = mouseEvent({ target: targetIn('cm-plain') });
      expect(domHandlers.contextmenu!(event, stubEditorView(fenced, fenced.indexOf('Not A Header')))).toBe(false);
      expect(oncontextaction).not.toHaveBeenCalled();
    });

    it('a right-click on a plain body line is not actionable', () => {
      const { domHandlers } = handlers({ getFilename: () => 'note' });
      const hdoc = '## My Header\n'
                 + '\n'
                 + 'just prose here';
      const event = mouseEvent({ target: targetIn('cm-plain') });
      expect(domHandlers.contextmenu!(event, stubEditorView(hdoc, hdoc.indexOf('prose')))).toBe(false);
      expect(oncontextaction).not.toHaveBeenCalled();
    });

    it('declines everything when no oncontextaction is wired', () => {
      const { domHandlers } = handlers({ oncontextaction: undefined });
      const target = targetIn('cm-wikilink-target');
      target.parentElement!.insertBefore(document.createTextNode('the-note'), target);
      expect(domHandlers.contextmenu!(mouseEvent({ target }), stubEditorView())).toBe(false);
    });

  });

  describe('mouseout (hover dismiss)', () => {

    it('dismisses when leaving a wiki element for a non-wiki one', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target'), relatedTarget: targetIn('cm-plain') });
      expect(domHandlers.mouseout!(event, stubEditorView())).toBe(false);
      expect(onhover).toHaveBeenCalledWith(null);
    });

    it('keeps the hover when moving between wiki elements', () => {
      const { domHandlers } = handlers();
      const event = mouseEvent({ target: targetIn('cm-wikilink-target'), relatedTarget: targetIn('cm-wikilink-header') });
      domHandlers.mouseout!(event, stubEditorView());
      expect(onhover).not.toHaveBeenCalled();
    });

    it('ignores a mouseout from a non-wiki element', () => {
      const { domHandlers } = handlers();
      domHandlers.mouseout!(mouseEvent({ target: targetIn('cm-plain') }), stubEditorView());
      expect(onhover).not.toHaveBeenCalled();
    });

  });

  describe('handleTableWikilinkPress (capture-phase)', () => {

    it('opens the cell link, dismisses the hover, and stops the event', () => {
      const { handleTableWikilinkPress } = handlers();
      const event = mouseEvent({ target: targetIn('cell', { 'data-wiki-fname': 'cell-note' }), ctrlKey: true });
      handleTableWikilinkPress(event);
      expect(onhover).toHaveBeenCalledWith(null);
      expect(openByFilename).toHaveBeenCalledWith('cell-note', { newTab: true });
      expect(event.preventDefault).toHaveBeenCalled();
      expect(event.stopPropagation).toHaveBeenCalled();
    });

    it('ignores presses outside any cell link', () => {
      const { handleTableWikilinkPress } = handlers();
      const event = mouseEvent({ target: targetIn('cm-plain') });
      handleTableWikilinkPress(event);
      expect(openByFilename).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('ignores a cell link whose data attr is empty', () => {
      const { handleTableWikilinkPress } = handlers();
      const event = mouseEvent({ target: targetIn('cell', { 'data-wiki-fname': '' }) });
      handleTableWikilinkPress(event);
      expect(openByFilename).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

  });

});
