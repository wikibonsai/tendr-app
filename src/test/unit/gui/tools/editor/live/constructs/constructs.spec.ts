/**
 * construct-level poke-suite for live mode's decoration modules — the widget
 * layer live.spec.ts stops short of: toDOM output, eq identity, ignoreEvent
 * routing, and the guard branches (no renderer, empty fences, span caps,
 * katex hard-failure, mermaid's async svg patch). Decorations are read off
 * revealField directly (no EditorView; jsdom does not lay out)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { GFM } from '@lezer/markdown';
import type { WidgetType } from '@codemirror/view';
import { wibomdExtensions } from '$lib/gui/tools/editor/codemirror/lang/constructs';
import { wikirefs, caml } from '$lib/gui/tools/editor/codemirror/lang';
import { revealBundle, revealField, themeChangedEffect } from '$lib/gui/tools/editor/live/reveal';
import { findVerticalStop } from '$lib/gui/tools/editor/live/cursor';

/**
 * katex: controllable stand-in — the widget contract under test is "delimiters
 * stripped, displayMode routed, hard-throw falls back to raw tex", not katex itself
 */
const katexMock = vi.hoisted(() => ({
  render: vi.fn((tex: string, el: HTMLElement, opts: { displayMode: boolean }): void => {
    if (tex.includes('KABOOM')) throw new Error('katex exploded');
    el.textContent = `KATEX[${opts.displayMode ? 'display' : 'inline'}]:${tex}`;
  }),
}));
vi.mock('katex', () => ({ default: katexMock }));

/** mermaid: the async svg pipeline must be able to resolve, return null, AND reject */
const mermaidMock = vi.hoisted(() => ({
  renderMermaidSvg: vi.fn<(source: string) => Promise<string | null>>(() => Promise.resolve(null)),
  pageMermaidTheme: vi.fn<() => 'dark' | 'default'>(() => 'default'),
}));
vi.mock('$lib/gui/markdown/mermaid', () => mermaidMock);

const lang = markdown({
  extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()],
});
const fmLang = yamlFrontmatter({ content: lang });

const render = (mkdn: string): string => `<div class="rendered">${mkdn}</div>`;
const EMBEDS: Record<string, string> = { 'target-note': '# embedded content' };
const embedSource = (fname: string): string | null => EMBEDS[fname] ?? null;

interface Deco {
  from: number;
  to: number;
  widget: WidgetType | null;
  widgetName: string | null;
  cls: string | null;
  block: boolean;
}

interface DecosOpts {
  language?: typeof lang;
  extensions?: Extension[]; // the revealBundle variant (default: render + embedSource)
}

function decosOf(doc: string, cursor: number = 0, opts: DecosOpts = {}): Deco[] {
  const state = EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: [opts.language ?? lang, ...(opts.extensions ?? revealBundle(render, embedSource))],
  });
  const out: Deco[] = [];
  state.field(revealField).between(0, doc.length, (from, to, deco) => {
    out.push({
      from,
      to,
      widget: (deco.spec.widget as WidgetType | undefined) ?? null,
      widgetName: (deco.spec.widget?.constructor?.name as string | undefined) ?? null,
      cls: (deco.spec.class as string | undefined) ?? null,
      block: deco.spec.block === true,
    });
  });
  return out;
}

const widgets = (ds: Deco[], name: string): Deco[] => ds.filter((d) => d.widgetName === name);
const conceals = (ds: Deco[]): Deco[] => ds.filter((d) => d.widgetName === null && d.cls === null && d.from < d.to);
const theWidget = (doc: string, name: string, cursor?: number, opts?: DecosOpts): WidgetType => {
  const ws = widgets(decosOf(doc, cursor ?? doc.length - 1, opts), name);
  expect(ws.length).toBe(1);
  return ws[0].widget!;
};

describe('callout construct', () => {

  it('block widget toDOM: a sanitized render of the whole quote', () => {
    const w = theWidget(
      '> [!note]\n'
    + '> the body\n'
    + '\n'
    + 'tail',
      'CalloutBlockWidget',
    );
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-rendered cm-live-callout-block');
    expect(el.innerHTML).toContain('class="rendered"');
    expect(el.innerHTML).toContain('[!note]');
    expect(w.ignoreEvent(undefined as never)).toBe(false); // clicks must reach widgetClickEntry
  });

  it('block widget eq: same html equal, different html not', () => {
    const a = theWidget(
      '> [!note]\n'
    + '> same\n'
    + '\n'
    + 'tail',
      'CalloutBlockWidget',
    );
    const b = theWidget(
      '> [!note]\n'
    + '> same\n'
    + '\n'
    + 'tail',
      'CalloutBlockWidget',
    );
    const c = theWidget(
      '> [!note]\n'
    + '> other\n'
    + '\n'
    + 'tail',
      'CalloutBlockWidget',
    );
    expect(a.eq(b)).toBe(true);
    expect(a.eq(c)).toBe(false);
  });

  it('unknown [!types] in a blockquote still render (regex takes any word)', () => {
    const doc = '> [!custom]\n'
              + '> body\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'CalloutBlockWidget').length).toBe(1);
  });

  it('FAILURE no renderer: the callout quote stays raw (no widget, no blank box)', () => {
    const doc = '> [!note]\n'
              + '> the body\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1, { extensions: revealBundle(undefined, embedSource) });
    expect(widgets(ds, 'CalloutBlockWidget').length).toBe(0);
  });

  it('plain blockquote DESCENDS: math inside a quote still widgets', () => {
    const doc = '> quoted $a+b$ here\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    expect(widgets(ds, 'CalloutBlockWidget').length).toBe(0);
    expect(widgets(ds, 'MathWidget').length).toBe(1);
  });

  it('stray inline [!note] outside a quote becomes a type chip', () => {
    const doc = 'text [!note] here\n'
              + '\n'
              + 'tail';
    const ds = widgets(decosOf(doc, doc.length - 1), 'CalloutChipWidget');
    expect(ds.length).toBe(1);
    expect(doc.slice(ds[0].from, ds[0].to)).toBe('[!note]');
    const el = ds[0].widget!.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-callout cm-live-callout-note');
    expect(el.textContent).toBe('Note');
    expect(ds[0].widget!.ignoreEvent(undefined as never)).toBe(false);
  });

  it('chip eq: same type equal, different type not', () => {
    const a = theWidget(
      'x [!tip] y\n'
    + '\n'
    + 'tail',
      'CalloutChipWidget',
    );
    const b = theWidget(
      'p [!tip] q\n'
    + '\n'
    + 'tail',
      'CalloutChipWidget',
    );
    const c = theWidget(
      'p [!warning] q\n'
    + '\n'
    + 'tail',
      'CalloutChipWidget',
    );
    expect(a.eq(b)).toBe(true);
    expect(a.eq(c)).toBe(false);
  });

  it('chip line revealed: cursor on the line keeps the marker raw', () => {
    const doc = 'text [!note] here\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.indexOf('[!')), 'CalloutChipWidget').length).toBe(0);
  });

  it('EDGE unknown inline [!custom] marker stays raw (generic CalloutMark, no chip)', () => {
    const doc = 'text [!custom] here\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'CalloutChipWidget').length).toBe(0);
  });

});

describe('mermaid construct', () => {

  const FENCE = '```mermaid\n'
              + 'graph TD;\n'
              + 'A-->B;\n'
              + '```\n'
              + '\n'
              + 'tail';

  it('toDOM shows the dimmed source synchronously, then patches in the svg', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValueOnce('<svg data-diagram="1"></svg>');
    const w = theWidget(FENCE, 'MermaidWidget');
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-mermaid');
    const pre = el.querySelector('pre.cm-live-mermaid-source');
    expect(pre?.textContent).toBe(
      'graph TD;\n'
    + 'A-->B;',
    );
    expect(mermaidMock.renderMermaidSvg).toHaveBeenCalledWith(
      'graph TD;\n'
    + 'A-->B;',
    );
    await Promise.resolve(); // flush the svg-patch microtask
    expect(el.innerHTML).toBe('<svg data-diagram="1"></svg>');
    expect(w.ignoreEvent(undefined as never)).toBe(false);
  });

  it('FAILURE svg render returns null (lib absent / bad diagram): the source stays visible', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValueOnce(null);
    const el = theWidget(FENCE, 'MermaidWidget').toDOM(undefined as never);
    await Promise.resolve();
    expect(el.querySelector('pre.cm-live-mermaid-source')).not.toBeNull();
  });

  // mermaid.ts toDOM: `void renderMermaidSvg(...).then(...)` has NO .catch —
  // a rejecting promise would be an unhandled rejection (fire-and-forget).
  // Today renderMermaidSvg can't reject (it catches internally and returns
  // null), so the branch is unreachable without blessing an unhandled
  // rejection in the test runner. Pinned, not fixed — reported upstream.
  it.todo('FAILURE a rejecting renderMermaidSvg is swallowed without a reporting .catch');

  it('eq: same source equal, different source not', () => {
    const a = theWidget(
      '```mermaid\n'
    + 'graph TD;\n'
    + '```\n'
    + '\n'
    + 'tail',
      'MermaidWidget',
    );
    const b = theWidget(
      '```mermaid\n'
    + 'graph TD;\n'
    + '```\n'
    + '\n'
    + 'tail',
      'MermaidWidget',
    );
    const c = theWidget(
      '```mermaid\n'
    + 'graph LR;\n'
    + '```\n'
    + '\n'
    + 'tail',
      'MermaidWidget',
    );
    expect(a.eq(b)).toBe(true);
    expect(a.eq(c)).toBe(false);
  });

  describe('a theme switch', () => {

    afterEach(() => {
      mermaidMock.pageMermaidTheme.mockReturnValue('default');
    });

    function mermaidWidgetOf(state: EditorState): WidgetType | null {
      let found: WidgetType | null = null;
      state.field(revealField).between(0, state.doc.length, (_from, _to, deco) => {
        const w: WidgetType | undefined = deco.spec.widget as WidgetType | undefined;
        if (w?.constructor.name === 'MermaidWidget') found = w;
      });
      return found;
    }

    it('rebuilds the diagram under the new theme', () => {
      const state: EditorState = EditorState.create({
        doc: FENCE,
        selection: { anchor: FENCE.length - 1 },
        extensions: [lang, ...revealBundle(render, embedSource)],
      });
      const before: WidgetType | null = mermaidWidgetOf(state);
      mermaidMock.pageMermaidTheme.mockReturnValue('dark');
      const after: WidgetType | null = mermaidWidgetOf(state.update({ effects: themeChangedEffect.of(null) }).state);
      expect(before).not.toBeNull();
      expect(after).not.toBeNull();
      expect(after?.eq(before as WidgetType)).toBe(false);
    });

    it('EDGE: a theme change within the same mermaid theme keeps the diagram', () => {
      const state: EditorState = EditorState.create({
        doc: FENCE,
        selection: { anchor: FENCE.length - 1 },
        extensions: [lang, ...revealBundle(render, embedSource)],
      });
      const before: WidgetType | null = mermaidWidgetOf(state);
      const after: WidgetType | null = mermaidWidgetOf(state.update({ effects: themeChangedEffect.of(null) }).state);
      expect(after?.eq(before as WidgetType)).toBe(true);
    });

  });

  it('EDGE empty mermaid fence (no code text) stays raw', () => {
    const doc = '```mermaid\n'
              + '```\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'MermaidWidget').length).toBe(0);
  });

  it('EDGE fence info is case-insensitive (```Mermaid renders)', () => {
    const doc = '```Mermaid\n'
              + 'graph TD;\n'
              + '```\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'MermaidWidget').length).toBe(1);
  });

});

describe('frontmatter construct (composite yamlFrontmatter language)', () => {

  const fmOpts: DecosOpts = { language: fmLang };
  const DOC = '---\n'
            + 'title: x\n'
            + '---\n'
            + '\n'
            + 'body';

  it('toDOM: one dim ⋯ marker holding the line', () => {
    const w = theWidget(DOC, 'FrontmatterWidget', DOC.length - 1, fmOpts);
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-frontmatter');
    expect(el.textContent).toBe('⋯');
  });

  it('estimatedHeight is pinned (CM height guess for the collapsed block)', () => {
    const w = theWidget(DOC, 'FrontmatterWidget', DOC.length - 1, fmOpts);
    expect(w.estimatedHeight).toBe(22);
  });

  it('eq: all frontmatter markers are interchangeable; clicks route to the editor', () => {
    const a = theWidget(DOC, 'FrontmatterWidget', DOC.length - 1, fmOpts);
    const b = theWidget(
      '---\n'
    + 'other: y\n'
    + '---\n'
    + '\n'
    + 'body',
      'FrontmatterWidget',
      undefined,
      fmOpts,
    );
    expect(a.eq(b)).toBe(true);
    expect(a.ignoreEvent(undefined as never)).toBe(false);
  });

});

describe('caml construct: a run folds to one `::` marker off-cursor', () => {

  const RUN = ': aa :: one\n'
            + ': bb :: two';
  const DOC = `${RUN}\n\ntail`;

  function stopFrom(doc: string, cursor: number, forward: boolean): number | null {
    const state = EditorState.create({
      doc, selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    return findVerticalStop(state, state.field(revealField), cursor, forward);
  }

  it('off-cursor: ONE block widget covers the whole run, nothing else decorates it', () => {
    const ds = decosOf(DOC, DOC.length - 1);
    const folds = widgets(ds, 'CamlFoldWidget');
    expect(folds.length).toBe(1);
    expect(folds[0]).toMatchObject({ from: 0, to: RUN.length, block: true });
    expect(ds.filter((d) => d.cls === 'cm-live-caml-key').length).toBe(0);
  });

  it('toDOM: one dim `::` marker holding the line', () => {
    const el = theWidget(DOC, 'CamlFoldWidget').toDOM(undefined as never);
    expect(el.className).toBe('cm-live-caml-fold');
    expect(el.textContent).toBe('::');
  });

  it('estimatedHeight is pinned; markers are interchangeable; clicks route to the editor', () => {
    const a = theWidget(DOC, 'CamlFoldWidget');
    const b = theWidget(
      ': other :: x\n'
    + '\n'
    + 'tail',
      'CamlFoldWidget',
    );
    expect(a.estimatedHeight).toBe(22);
    expect(a.eq(b)).toBe(true);
    expect(a.ignoreEvent(undefined as never)).toBe(false);
  });

  it('cursor on ANY run line unfolds the run: that line raw, the others aligned', () => {
    const ds = decosOf(DOC, 2);
    expect(widgets(ds, 'CamlFoldWidget').length).toBe(0);
    const keys = ds.filter((d) => d.cls === 'cm-live-caml-key');
    expect(keys.map((k) => DOC.slice(k.from, k.to))).toEqual(['bb']);
  });

  it('a selection reaching into the run unfolds it', () => {
    const state = EditorState.create({
      doc: DOC, selection: { anchor: DOC.length - 1, head: RUN.length - 1 },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    let folds: number = 0;
    state.field(revealField).between(0, DOC.length, (_f, _t, d) => {
      if (d.spec.widget?.constructor?.name === 'CamlFoldWidget') folds++;
    });
    expect(folds).toBe(0);
  });

  it('EDGE: a list value folds with its key', () => {
    const run = ': list ::\n'
              + '- [[a]]\n'
              + '- [[b]]';
    const folds = widgets(decosOf(`${run}\n\ntail`, run.length + 3), 'CamlFoldWidget');
    expect(folds).toMatchObject([{ from: 0, to: run.length }]);
  });

  it('EDGE: separate runs fold separately; unfolding one leaves the other folded', () => {
    const doc = ': a :: 1\n'
              + '\n'
              + ': b :: 2\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'CamlFoldWidget').length).toBe(2);
    const folds = widgets(decosOf(doc, 1), 'CamlFoldWidget');
    expect(folds.length).toBe(1);
    expect(doc.slice(folds[0].from, folds[0].to)).toBe(': b :: 2');
  });

  it('EDGE: a run under a paragraph folds only its own lines', () => {
    const doc = 'para text\n'
              + ': k :: v\n'
              + '\n'
              + 'tail';
    const folds = widgets(decosOf(doc, doc.length - 1), 'CamlFoldWidget');
    expect(doc.slice(folds[0].from, folds[0].to)).toBe(': k :: v');
  });

  it('EDGE: folded wiki values add no decorations of their own inside the run', () => {
    const doc = ': type :: [[ref]]\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    expect(ds.filter((d) => d.from < ': type :: [[ref]]'.length && d.widgetName !== 'CamlFoldWidget')).toEqual([]);
  });

  it('vertical stop: down from above enters the FIRST run line, up from below the LAST', () => {
    const doc = `above\n${RUN}\nbelow`;
    const first: number = doc.indexOf(': aa');
    const last: number = doc.indexOf(': bb');
    expect(stopFrom(doc, 0, true)).toBe(first);
    expect(stopFrom(doc, doc.indexOf('below'), false)).toBe(last);
  });

  it('FAILURE: `::` inside a code fence is not caml and never folds', () => {
    const doc = '```\n'
              + ': aa :: one\n'
              + '```\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'CamlFoldWidget').length).toBe(0);
  });

});

describe('math construct', () => {

  it('toDOM inline: delimiters stripped, inline mode', () => {
    const w = theWidget(
      'text\n'
    + '$a+b$ tail\n',
      'MathWidget',
      0, // cursor OFF the math line
    );
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-math');
    expect(el.textContent).toBe('KATEX[inline]:a+b');
    expect(w.ignoreEvent(undefined as never)).toBe(false);
  });

  it('toDOM display: $$ delimiters stripped, display mode + display class', () => {
    const w = theWidget(
      'text\n'
    + '$$E=mc^2$$\n'
    + '\n'
    + 'tail',
      'MathWidget',
    );
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-math cm-live-math-display');
    expect(el.textContent).toBe('KATEX[display]:E=mc^2');
  });

  it('FAILURE katex hard-throw: the raw tex shows, never a blank', () => {
    const w = theWidget(
      'text\n'
    + '$KABOOM$ tail\n',
      'MathWidget',
      0,
    );
    const el = w.toDOM(undefined as never);
    expect(el.textContent).toBe('KABOOM'); // distinguishable fallback: the tex itself
  });

  it('eq: tex AND display mode both participate', () => {
    const inline = theWidget(
      'text\n'
    + '$x$ tail\n',
      'MathWidget',
      0,
    );
    const inline2 = theWidget(
      'also\n'
    + '$x$ pad\n',
      'MathWidget',
      0,
    );
    const display = theWidget(
      'text\n'
    + '$$x$$\n'
    + '\n'
    + 'tail',
      'MathWidget',
      0,
    );
    const other = theWidget(
      'text\n'
    + '$y$ tail\n',
      'MathWidget',
      0,
    );
    expect(inline.eq(inline2)).toBe(true);
    expect(inline.eq(display)).toBe(false);  // same tex, different mode
    expect(inline.eq(other)).toBe(false);
  });

  it('EDGE whitespace-only tex stays raw (no empty widget)', () => {
    const doc = 'text\n'
              + '$$ $$\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, 0), 'MathWidget').length).toBe(0);
  });

  it('EDGE paragraph-spanning stray-$ pair over the span cap stays raw', () => {
    const doc = `price $${'a'.repeat(600)}$ end\n\ntail`;
    expect(widgets(decosOf(doc, doc.length - 1), 'MathWidget').length).toBe(0);
  });

  function stopFrom(doc: string, cursor: number, forward: boolean): number | null {
    const state = EditorState.create({
      doc, selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    return findVerticalStop(state, state.field(revealField), cursor, forward);
  }

  it('entryPos: UP into single-line $$math$$ lands just inside the closing delimiters', () => {
    const doc = 'above\n'
              + '$$E=mc^2$$\n'
              + 'below';
    expect(stopFrom(doc, doc.indexOf('below'), false)).toBe(doc.indexOf('$$E') + '$$E=mc^2$$'.length - 2);
  });

  it('entryPos: single-$ inline math on its own line enters past ONE delimiter', () => {
    const doc = 'above\n'
              + '$a+b$\n'
              + 'below';
    expect(stopFrom(doc, 0, true)).toBe(doc.indexOf('$a') + 1);
  });

});

describe('embed construct', () => {

  it('toDOM: the rendered target content, sanitized', () => {
    const w = theWidget(
      'before\n'
    + '![[target-note]]\n'
    + 'after',
      'EmbedWidget',
      0,
    );
    const el = w.toDOM(undefined as never);
    expect(el.className).toBe('cm-live-rendered cm-live-embed');
    expect(el.innerHTML).toContain('# embedded content');
    expect(w.ignoreEvent(undefined as never)).toBe(false);
  });

  it('eq: same html equal, different html not', () => {
    const a = theWidget(
      '![[target-note]]\n'
    + '\n'
    + 'tail',
      'EmbedWidget',
    );
    const b = theWidget(
      'x\n'
    + '![[target-note]]\n'
    + '\n'
    + 'tail',
      'EmbedWidget',
    );
    expect(a.eq(b)).toBe(true);
    const other = (fname: string): string | null => (fname === 'target-note' ? 'different' : null);
    const c = theWidget(
      '![[target-note]]\n'
    + '\n'
    + 'tail',
      'EmbedWidget',
      undefined,
      { extensions: revealBundle(render, other) },
    );
    expect(a.eq(c)).toBe(false);
  });

  it('EDGE inline embed among text: the span conceals, the render drops below the line', () => {
    const doc = 'before ![[target-note]] after\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    const es = widgets(ds, 'EmbedWidget');
    expect(es.length).toBe(1);
    expect(es[0].from).toBe(es[0].to); // point widget at line end
    expect(es[0].from).toBe(doc.indexOf(' after') + ' after'.length);
    const span = conceals(ds).find((c) => c.from === doc.indexOf('![['));
    expect(span?.to).toBe(doc.indexOf(']]') + 2);
  });

  it('EDGE cursor on an inline-embed line: source revealed, render still below', () => {
    const doc = 'before ![[target-note]] after\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf('![[') + 1);
    expect(conceals(ds).some((c) => c.from === doc.indexOf('![['))).toBe(false);
    const es = widgets(ds, 'EmbedWidget');
    expect(es.length).toBe(1);
    expect(es[0].from).toBe(es[0].to);
  });

  it('FAILURE no embedSource lookup: embeds stay raw', () => {
    const doc = '![[target-note]]\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1, { extensions: revealBundle(render, undefined) });
    expect(widgets(ds, 'EmbedWidget').length).toBe(0);
  });

  it('FAILURE no renderer: embeds stay raw even with a source', () => {
    const doc = '![[target-note]]\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1, { extensions: revealBundle(undefined, embedSource) });
    expect(widgets(ds, 'EmbedWidget').length).toBe(0);
  });

  it('EDGE pathological embed target is capped before rendering', () => {
    const big = (fname: string): string | null => (fname === 'target-note' ? 'x'.repeat(25000) : null);
    const spy = vi.fn(render);
    const doc = '![[target-note]]\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1, { extensions: revealBundle(spy, big) });
    expect(widgets(ds, 'EmbedWidget').length).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].length).toBe(20000); // MAX_EMBED_CHARS
  });

  it('EDGE empty / whitespace-only embed targets render nothing', () => {
    for (const doc of [
      'see ![[]] here\n'
    + '\n'
    + 'tail',
      'see ![[ ]] here\n'
    + '\n'
    + 'tail',
    ]) {
      expect(widgets(decosOf(doc, doc.length - 1), 'EmbedWidget').length).toBe(0);
    }
  });

});
