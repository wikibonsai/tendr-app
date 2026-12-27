/**
 * cm-search-panel — the keydown dispatcher + the imperative panel styling, run
 * against a REAL EditorView and the real @codemirror/search panel in jsdom (the
 * Escape-vs-completion yield is covered in cm-search-panel.spec.ts /
 * completion-escape.spec.ts; the guards + the other key branches + the DOM
 * styling passes are locked here). rAF-deferred work is awaited sibling-style
 * (completion-escape.spec.ts)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { openSearchPanel, searchPanelOpen, setSearchQuery, SearchQuery } from '@codemirror/search';
import {
  handleSearchKeydown,
  styleSearchOptions,
  styleSearchButtons,
  toggleReplaceRow,
  type SearchKeyContext,
} from '$lib/gui/tools/editor/codemirror/cm-search-panel';

let view: EditorView;

const KEYS: Record<string, string> = {
  'editor.find': 'f',
  'editor.findReplace': 'r',
  'editor.closeSearch': 'Escape',
  'editor.findNext': 'n',
  'editor.findPrev': 'p',
};

function frame(): Promise<void> {
  return new Promise((r) => setTimeout(r, 40));   // > one rAF tick in jsdom
}

function mount(doc: string = 'foo bar foo baz foo'): void {
  view = new EditorView({ parent: document.body, state: EditorState.create({ doc }) });
}

function makeCtx(overrides: Partial<SearchKeyContext> = {}): SearchKeyContext {
  return {
    getView: () => view,
    getContainer: () => view.dom,
    isRecording: () => false,
    matchesEvent: (e: KeyboardEvent, combo: string): boolean => e.key === combo,
    getKey: (id: string): string => KEYS[id] ?? `__${id}__`,
    formatCombo: (k: string): string => `⌘${k}`,
    isCompletionActive: () => false,
    ...overrides,
  };
}

function keyEvent(key: string, target?: HTMLElement): KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  return {
    key,
    target: target ?? view.contentDOM,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

function panel(): HTMLElement | null {
  return view.dom.querySelector('.cm-search');
}

function searchInput(): HTMLInputElement {
  const el = view.dom.querySelector('.cm-search .cm-textfield') as HTMLInputElement | null;
  expect(el).not.toBeNull();
  return el!;
}

beforeEach(() => mount());
afterEach(() => {
  view?.destroy();
  document.body.innerHTML = '';
});

describe('handleSearchKeydown — guards', () => {

  it('does nothing without a view / without a container / while recording', () => {
    for (const ctx of [
      makeCtx({ getView: () => null }),
      makeCtx({ getContainer: () => undefined }),
      makeCtx({ isRecording: () => true }),
    ]) {
      const event = keyEvent('f');
      handleSearchKeydown(event, ctx);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(searchPanelOpen(view.state)).toBe(false);
  });

  it('ignores keys whose target lives outside the container', () => {
    const outside = document.createElement('div');
    const event = keyEvent('f', outside);
    handleSearchKeydown(event, makeCtx());
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(searchPanelOpen(view.state)).toBe(false);
  });

  it('an unbound key falls through every branch untouched', () => {
    const event = keyEvent('z');
    handleSearchKeydown(event, makeCtx());
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(searchPanelOpen(view.state)).toBe(false);
  });

});

describe('handleSearchKeydown — find / replace / close / next / prev', () => {

  it('find opens the panel find-only, styles it, and focuses the input', async () => {
    const event = keyEvent('f');
    handleSearchKeydown(event, makeCtx());
    expect(event.preventDefault).toHaveBeenCalled();
    expect(searchPanelOpen(view.state)).toBe(true);
    await frame();
    // replace row hidden
    const replaceInput = view.dom.querySelector('.cm-search input[name="replace"]') as HTMLElement;
    expect(replaceInput.style.display).toBe('none');
    // styling passes ran (buttons re-labeled, options cluster built)
    expect((view.dom.querySelector('.cm-search button[name="next"]') as HTMLElement).textContent).toBe('↓');
    expect(searchInput().dataset.optionsStyled).toBe('1');
    expect(document.activeElement).toBe(searchInput());
  });

  it('find survives the view vanishing before the rAF styling runs', async () => {
    let calls: number = 0;
    const v = view;
    // present for the handler itself, gone by the rAF callback
    const ctx = makeCtx({ getView: () => (++calls <= 1 ? v : null) });
    handleSearchKeydown(keyEvent('f'), ctx);
    await frame();
    // the rAF styling pass (ctx formatters + focus) was skipped — the tooltip
    // still carries toggleReplaceRow's sync identity-fallback, not '⌘n'
    const next = v.dom.querySelector('.cm-search button[name="next"]') as HTMLElement;
    expect(next.title).toBe('Next (editor.findNext)');
    expect(document.activeElement).not.toBe(v.dom.querySelector('.cm-search .cm-textfield'));
  });

  it('replace survives the view vanishing before its rAF styling runs', async () => {
    let calls: number = 0;
    const v = view;
    const ctx = makeCtx({ getView: () => (++calls <= 1 ? v : null) });
    handleSearchKeydown(keyEvent('r'), ctx);
    await frame();
    const next = v.dom.querySelector('.cm-search button[name="next"]') as HTMLElement;
    expect(next.title).toBe('Next (editor.findNext)');   // sync fallback only
  });

  it('replace opens the panel with the replace row shown', async () => {
    handleSearchKeydown(keyEvent('r'), makeCtx());
    expect(searchPanelOpen(view.state)).toBe(true);
    await frame();
    const replaceInput = view.dom.querySelector('.cm-search input[name="replace"]') as HTMLElement;
    expect(replaceInput.style.display).toBe('');
    const replaceBtn = view.dom.querySelector('.cm-search button[name="replace"]') as HTMLElement;
    expect(replaceBtn.style.display).toBe('inline-flex');
  });

  it('close shuts the panel and refocuses the editor', async () => {
    handleSearchKeydown(keyEvent('f'), makeCtx());
    await frame();
    const event = keyEvent('Escape');
    handleSearchKeydown(event, makeCtx());
    expect(event.preventDefault).toHaveBeenCalled();
    expect(searchPanelOpen(view.state)).toBe(false);
    expect(view.hasFocus || document.activeElement === view.contentDOM).toBe(true);
  });

  it('next / prev step the selection through the real matches', () => {
    openSearchPanel(view);
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'foo' })) });
    const sel = (): [number, number] => [view.state.selection.main.from, view.state.selection.main.to];

    const next1 = keyEvent('n');
    handleSearchKeydown(next1, makeCtx());
    expect(next1.preventDefault).toHaveBeenCalled();
    expect(sel()).toEqual([0, 3]);

    handleSearchKeydown(keyEvent('n'), makeCtx());
    expect(sel()).toEqual([8, 11]);

    const prev = keyEvent('p');
    handleSearchKeydown(prev, makeCtx());
    expect(prev.preventDefault).toHaveBeenCalled();
    expect(sel()).toEqual([0, 3]);
  });

});

describe('styleSearchOptions', () => {

  it('builds the wrapper + [Aa][×] cluster and neuters autofill, once', () => {
    openSearchPanel(view);
    styleSearchOptions(view);

    const input = searchInput();
    expect(input.dataset.optionsStyled).toBe('1');
    for (const field of view.dom.querySelectorAll('.cm-search .cm-textfield')) {
      expect(field.getAttribute('autocomplete')).toBe('off');
      expect(field.getAttribute('spellcheck')).toBe('false');
    }
    // input re-parented into the positioning wrapper
    expect(input.parentElement!.style.position).toBe('relative');
    const cluster = view.dom.querySelector('.cm-search .cm-search-options') as HTMLElement;
    expect(cluster).not.toBeNull();

    // idempotent: a second pass must not duplicate the cluster
    styleSearchOptions(view);
    expect(view.dom.querySelectorAll('.cm-search-options').length).toBe(1);
  });

  it('the Aa button toggles the real case checkbox (change event + emphasis style)', () => {
    openSearchPanel(view);
    styleSearchOptions(view);
    const checkbox = view.dom.querySelector('.cm-search input[name="case"]') as HTMLInputElement;
    const changed = vi.fn();
    checkbox.addEventListener('change', changed);
    const btn = Array.from(view.dom.querySelectorAll('.cm-search-options button'))
      .find((b) => b.textContent === 'Aa') as HTMLButtonElement;
    expect(btn).toBeDefined();
    expect(btn.title).toBe('Match Case');
    // the original checkbox label is hidden out of the row
    expect((checkbox.parentElement as HTMLElement).style.display).toBe('none');

    btn.click();
    expect(checkbox.checked).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(btn.style.fontWeight).toBe('800');
    btn.click();
    expect(checkbox.checked).toBe(false);
    expect(btn.style.fontWeight).toBe('600');
  });

  it('the close × hides while the query is empty and shows once there is one', () => {
    openSearchPanel(view);
    styleSearchOptions(view);
    const closeBtn = view.dom.querySelector('.cm-search-options button[name="close"]') as HTMLElement;
    expect(closeBtn).not.toBeNull();                       // moved into the cluster
    expect(closeBtn.style.display).toBe('none');           // empty input → hidden
    const input = searchInput();
    input.value = 'foo';
    input.dispatchEvent(new Event('input'));
    expect(closeBtn.style.display).toBe('');
  });

  it('no-ops when the panel is not open', () => {
    expect(() => styleSearchOptions(view)).not.toThrow();
    expect(view.dom.querySelector('.cm-search-options')).toBeNull();
  });

  it('skips a missing case checkbox without crashing', () => {
    openSearchPanel(view);
    const checkbox = view.dom.querySelector('.cm-search input[name="case"]') as HTMLInputElement;
    checkbox.parentElement!.remove();
    styleSearchOptions(view);
    const cluster = view.dom.querySelector('.cm-search-options') as HTMLElement;
    expect(cluster).not.toBeNull();
    expect(Array.from(cluster.querySelectorAll('button')).some((b) => b.textContent === 'Aa')).toBe(false);
  });

  it('tolerates a missing close button', () => {
    openSearchPanel(view);
    view.dom.querySelector('.cm-search button[name="close"]')!.remove();
    expect(() => styleSearchOptions(view)).not.toThrow();
    expect(view.dom.querySelector('.cm-search-options')).not.toBeNull();
  });

});

describe('styleSearchButtons', () => {

  it('re-labels the nav buttons, injects the svg icons, and sets tooltips', () => {
    openSearchPanel(view);
    styleSearchButtons(view, (k) => `⌘${k}`, (id) => KEYS[id] ?? id);
    const btn = (name: string): HTMLElement => view.dom.querySelector(`.cm-search button[name="${name}"]`) as HTMLElement;
    expect(btn('next').textContent).toBe('↓');
    expect(btn('prev').textContent).toBe('↑');
    expect(btn('select').textContent).toBe('all');
    expect(btn('replace').innerHTML).toContain('<svg');
    expect(btn('replaceAll').innerHTML).toContain('<svg');
    expect(btn('next').title).toBe('Next (⌘n)');
    expect(btn('prev').title).toBe('Previous (⌘p)');
    expect(btn('select').title).toBe('Select all matches');
  });

  it('labels style once (dataset guard) while tooltips refresh every pass', () => {
    openSearchPanel(view);
    styleSearchButtons(view, (k) => k, (id) => id);
    const next = view.dom.querySelector('.cm-search button[name="next"]') as HTMLElement;
    next.textContent = 'custom';                     // pretend someone re-labeled it
    styleSearchButtons(view, (k) => `[${k}]`, (id) => KEYS[id] ?? id);
    expect(next.textContent).toBe('custom');         // dataset.styled blocks re-labeling
    expect(next.title).toBe('Next ([n])');           // tooltip still refreshed
  });

  it('no-ops when the panel is not open', () => {
    expect(() => styleSearchButtons(view, (k) => k, (id) => id)).not.toThrow();
  });

});

describe('toggleReplaceRow', () => {

  function replaceEls(): { input: HTMLElement; btn: HTMLElement; all: HTMLElement } {
    return {
      input: view.dom.querySelector('.cm-search input[name="replace"]') as HTMLElement,
      btn: view.dom.querySelector('.cm-search button[name="replace"]') as HTMLElement,
      all: view.dom.querySelector('.cm-search button[name="replaceAll"]') as HTMLElement,
    };
  }

  it('hides and shows the replace row', () => {
    openSearchPanel(view);
    toggleReplaceRow(view, false);
    let els = replaceEls();
    expect(els.input.style.display).toBe('none');
    expect(els.btn.style.display).toBe('none');
    expect(els.all.style.display).toBe('none');
    toggleReplaceRow(view, true);
    els = replaceEls();
    expect(els.input.style.display).toBe('');
    expect(els.btn.style.display).toBe('inline-flex');
    expect(els.all.style.display).toBe('inline-flex');
  });

  it('retries once on the next frame when the panel DOM is not there yet', async () => {
    toggleReplaceRow(view, false);          // panel not open → first apply() misses
    openSearchPanel(view);                  // panel lands before the rAF retry
    await frame();
    expect((view.dom.querySelector('.cm-search input[name="replace"]') as HTMLElement).style.display).toBe('none');
  });

  it('gives up silently when the panel never appears (single retry, pinned)', async () => {
    // pins current behavior: ONE rAF retry, then the toggle is dropped without
    // signal — acceptable only because the panel lands next frame in practice.
    expect(() => toggleReplaceRow(view, false)).not.toThrow();
    await frame();
    expect(panel()).toBeNull();
  });

});
