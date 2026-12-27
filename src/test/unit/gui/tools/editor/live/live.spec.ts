/**
 * poke-suite for live mode — decoration-level assertions against revealField
 * (no EditorView needed: the field builds from state, and ensureSyntaxTree
 * parses synchronously inside build()), plus the pure cursor-physics helpers.
 *
 * Covers the reveal rhythm (cursor line = raw), the math guards, callout
 * block widgets, embed hide/reveal, and the caml conceal/alignment — incl.
 * wikiattr values (`:type::[[ref]]` values must stay visible)
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { GFM } from '@lezer/markdown';
import { wibomdExtensions } from '$lib/gui/tools/editor/codemirror/lang/constructs';
import { wikirefs, caml } from '$lib/gui/tools/editor/codemirror/lang';
import { revealBundle, revealField, liveMarkdownRenderer } from '$lib/gui/tools/editor/live/reveal';
import { findVerticalStop, verticalStep, lineEdge, chooseLineEdge, isStaleRepeat, REPEAT_STALE_MS } from '$lib/gui/tools/editor/live/cursor';
import type { EditorView } from '@codemirror/view';
import { setLogLevel } from '$lib/system/logger';
import { logged } from '../../../../fixtures/logged';

const lang = markdown({
  extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()],
});
/**
 * the composite language the editor actually uses for .md files: yaml
 * frontmatter wrapping wiki-markdown (mirrors CodeMirrorEditor.svelte)
 */
const fmLang = yamlFrontmatter({ content: lang });

const render = (mkdn: string): string => `<div class="rendered">${mkdn}</div>`;
const EMBEDS: Record<string, string> = { 'target-note': '# embedded content' };
const embedSource = (fname: string): string | null => EMBEDS[fname] ?? null;

interface Deco {
  from: number;
  to: number;
  widget: string | null;   // widget constructor name
  cls: string | null;      // mark class
  block: boolean;
}

function decosOf(doc: string, cursor: number = 0): Deco[] {
  const state = EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: [lang, ...revealBundle(render, embedSource)],
  });
  const out: Deco[] = [];
  state.field(revealField).between(0, doc.length, (from, to, deco) => {
    out.push({
      from,
      to,
      widget: (deco.spec.widget?.constructor?.name as string | undefined) ?? null,
      cls: (deco.spec.class as string | undefined) ?? null,
      block: deco.spec.block === true,
    });
  });
  return out;
}

const widgets = (ds: Deco[], name: string): Deco[] => ds.filter((d) => d.widget === name);
const conceals = (ds: Deco[]): Deco[] => ds.filter((d) => d.widget === null && d.cls === null && d.from < d.to);

describe('live frontmatter (composite yamlFrontmatter language)', () => {

  function fmDecosOf(doc: string, cursor: number = 0): Deco[] {
    const state = EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [fmLang, ...revealBundle(render, embedSource)],
    });
    const out: Deco[] = [];
    state.field(revealField).between(0, doc.length, (from, to, deco) => {
      out.push({
        from,
        to,
        widget: (deco.spec.widget?.constructor?.name as string | undefined) ?? null,
        cls: (deco.spec.class as string | undefined) ?? null,
        block: deco.spec.block === true,
      });
    });
    return out;
  }

  it('closed frontmatter block-conceals off-cursor, aligned to the fence line end', () => {
    const doc = '---\n'
              + 'title: x\n'
              + 'tags: [a, b]\n'
              + '---\n'
              + '\n'
              + 'body';
    const fs = fmDecosOf(doc, doc.length - 1).filter((d) => d.widget === 'FrontmatterWidget');
    expect(fs.length).toBe(1);
    expect(fs[0].block).toBe(true);
    // Frontmatter's node.to includes the trailing newline — the replace must
    // stop at the closing fence's line END or CM rejects the block range
    expect(doc.slice(fs[0].from, fs[0].to)).toBe(
      '---\n'
    + 'title: x\n'
    + 'tags: [a, b]\n'
    + '---',
    );
  });

  it('reveals raw yaml when the cursor is inside the frontmatter', () => {
    const doc = '---\n'
              + 'title: x\n'
              + '---\n'
              + '\n'
              + 'body';
    const inside = doc.indexOf('title');
    expect(fmDecosOf(doc, inside).filter((d) => d.widget === 'FrontmatterWidget').length).toBe(0);
  });

  it('UNCLOSED frontmatter is never concealed (it spans the whole doc while typing)', () => {
    const doc = '---\n'
              + 'title: x\n'
              + '\n'
              + 'body no close';
    expect(fmDecosOf(doc, doc.length - 1).filter((d) => d.widget === 'FrontmatterWidget').length).toBe(0);
  });

  it('body constructs still fire under the composite language', () => {
    const doc = '---\n'
              + 'title: x\n'
              + '---\n'
              + '\n'
              + 'text\n'
              + '$a+b$ tail\n';
    // cursor on the 'text' line: outside the fm AND off the math line
    const ds = fmDecosOf(doc, doc.indexOf('text'));
    expect(ds.filter((d) => d.widget === 'FrontmatterWidget').length).toBe(1);
    expect(ds.filter((d) => d.widget === 'MathWidget').length).toBe(1);
  });

  it('docs without frontmatter are untouched', () => {
    const doc = 'plain body\n'
              + '$a+b$\n';
    expect(fmDecosOf(doc, 0).filter((d) => d.widget === 'FrontmatterWidget').length).toBe(0);
  });

});

describe('live extras: math', () => {

  it('inline $math$ renders a widget when the cursor is elsewhere', () => {
    const doc = 'text\n'
              + '$a+b$ tail\n';
    const ms = widgets(decosOf(doc, 0), 'MathWidget');
    expect(ms.length).toBe(1);
    expect(doc.slice(ms[0].from, ms[0].to)).toBe('$a+b$');
  });

  it('reveals raw tex when the cursor is on the line', () => {
    const doc = 'text\n'
              + '$a+b$ tail\n';
    expect(widgets(decosOf(doc, doc.indexOf('$') + 1), 'MathWidget').length).toBe(0);
  });

  it('cursor ANYWHERE on the line reveals the math (full-line reveal)', () => {
    const doc = 'text\n'
              + '$a+b$ tail\n';
    expect(widgets(decosOf(doc, doc.indexOf('tail')), 'MathWidget').length).toBe(0);
  });

  it('display $$math$$ spanning lines renders (StateField may cross line breaks)', () => {
    const doc = '$$\n'
              + 'E=mc^2\n'
              + '$$\n'
              + '\n'
              + 'tail';
    const ms = widgets(decosOf(doc, doc.length - 1), 'MathWidget');
    expect(ms.length).toBe(1);
  });

  it('stray single-$ pairing across lines stays raw (price guard)', () => {
    const doc = 'price $5 today\n'
              + 'and $10 tomorrow\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'MathWidget').length).toBe(0);
  });

});

describe('live extras: callouts', () => {

  it('a [!note] blockquote becomes one block widget', () => {
    const doc = '> [!note]\n'
              + '> the body\n'
              + '\n'
              + 'tail';
    const cs = widgets(decosOf(doc, doc.length - 1), 'CalloutBlockWidget');
    expect(cs.length).toBe(1);
    expect(cs[0].block).toBe(true);
    expect(doc.slice(cs[0].from, cs[0].to)).toBe(
      '> [!note]\n'
    + '> the body',
    );
  });

  it('reveals the raw quote when the cursor is inside it', () => {
    const doc = '> [!note]\n'
              + '> the body\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, 3), 'CalloutBlockWidget').length).toBe(0);
  });

  it('plain blockquotes are untouched', () => {
    const doc = '> just a quote\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'CalloutBlockWidget').length).toBe(0);
  });

});

describe('live extras: embeds', () => {

  it('an embed-only line is block-replaced by the render (source hidden)', () => {
    const doc = 'before\n'
              + '![[target-note]]\n'
              + 'after';
    const es = widgets(decosOf(doc, 0), 'EmbedWidget');
    expect(es.length).toBe(1);
    expect(es[0].block).toBe(true);
    expect(es[0].from).toBeLessThan(es[0].to); // replaces the line, not a point
  });

  it('cursor on the embed line reveals the source ABOVE the render', () => {
    const doc = 'before\n'
              + '![[target-note]]\n'
              + 'after';
    const es = widgets(decosOf(doc, doc.indexOf('![[') + 1), 'EmbedWidget');
    expect(es.length).toBe(1);
    expect(es[0].from).toBe(es[0].to); // point widget below the (visible) line
  });

  it('zombie embeds render nothing', () => {
    const doc = '![[nowhere]]\n'
              + '\n'
              + 'tail';
    expect(widgets(decosOf(doc, doc.length - 1), 'EmbedWidget').length).toBe(0);
  });

});

describe('live wikilinks', () => {

  // a conceal exactly covering [from, to)
  const concealAt = (ds: Deco[], from: number, to: number): boolean =>
    conceals(ds).some((c) => c.from === from && c.to === to);

  it('plain link: brackets concealed, target visible', () => {
    const doc = 'see [[plain]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    expect(concealAt(ds, doc.indexOf('[['), doc.indexOf('[[') + 2)).toBe(true);
    expect(concealAt(ds, doc.indexOf(']]'), doc.indexOf(']]') + 2)).toBe(true);
    // target text untouched
    const t = doc.indexOf('plain');
    expect(conceals(ds).every((c) => c.to <= t || c.from >= t + 'plain'.length)).toBe(true);
  });

  it('aliased link conceals the PIPE with the head — only the label shows', () => {
    const doc = 'see [[note|my label]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    const head = doc.indexOf('[[');
    const pipe = doc.indexOf('|');
    // head conceal runs THROUGH the pipe (the `|` WikiLinkLabelMark sits just before the label text)
    expect(concealAt(ds, head, pipe + 1)).toBe(true);
    expect(concealAt(ds, doc.indexOf(']]'), doc.indexOf(']]') + 2)).toBe(true);
    // the label itself untouched
    const l = doc.indexOf('my label');
    expect(conceals(ds).every((c) => c.to <= l || c.from >= l + 'my label'.length)).toBe(true);
  });

  it('typed mid-prose link conceals type + marks — only the target shows', () => {
    const doc = 'see :type::[[typed]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);
    const start = doc.indexOf(':type');
    const target = doc.indexOf('typed]]');
    // everything from the leading `:` through `[[` is concealed (as 1+ ranges)
    for (let pos = start; pos < target; pos++) {
      expect(conceals(ds).some((c) => c.from <= pos && pos < c.to)).toBe(true);
    }
    expect(concealAt(ds, doc.indexOf(']]'), doc.indexOf(']]') + 2)).toBe(true);
    expect(conceals(ds).every((c) => c.to <= target || c.from >= target + 'typed'.length)).toBe(true);
  });

  it('wikiattr values get their brackets concealed (caml descends into values)', () => {
    // cursor on the run's OTHER line: the run is unfolded, the attr line concealed
    const doc = ': attr :: [[ref]]\n'
              + ': k :: v\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf(': k'));
    expect(concealAt(ds, doc.indexOf('[['), doc.indexOf('[[') + 2)).toBe(true);
    expect(concealAt(ds, doc.indexOf(']]'), doc.indexOf(']]') + 2)).toBe(true);
  });

  it('reveals raw syntax on the cursor line', () => {
    const doc = 'see [[note|my label]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf('note'));
    expect(conceals(ds).length).toBe(0);
  });

  it('cursor ANYWHERE on the line reveals the link (full-line reveal, RULED 2026-08-31)', () => {
    // one rhythm with atomic's native links (patched to line-scope): the
    // whole line edits raw when the cursor is on it
    const doc = 'see [[note|my label]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, 0);   // cursor at 's' — same line, outside the span
    expect(conceals(ds).length).toBe(0);
  });

});

describe('live wikilink titles (plain-link substitution)', () => {

  // linkLabel stub mirroring CodeMirrorEditor's wiring: 'i.root' resolves to its title (a
  // live doctype note); everything else keeps raw (zombie / label === filename → null).
  const linkLabelStub = (target: string): { label: string; doctype: string } | null =>
    target === 'i.root' ? { label: 'root index', doctype: 'index' } : null;

  function titleDecosOf(doc: string, cursor: number = 0): Deco[] {
    const state = EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource, linkLabelStub)],
    });
    const out: Deco[] = [];
    state.field(revealField).between(0, doc.length, (from, to, deco) => {
      out.push({
        from,
        to,
        widget: (deco.spec.widget?.constructor?.name as string | undefined) ?? null,
        cls: (deco.spec.class as string | undefined) ?? null,
        block: deco.spec.block === true,
      });
    });
    return out;
  }
  const titleWidgets = (ds: Deco[]): Deco[] => widgets(ds, 'HtmlTextWidget');

  it('resolved plain [[i.root]] → a title widget over the target span (brackets still concealed)', () => {
    const doc = 'see [[i.root]] ok\n'
              + '\n'
              + 'tail';
    const ds = titleDecosOf(doc, doc.length - 1);
    const ws = titleWidgets(ds);
    expect(ws.length).toBe(1);
    const t = doc.indexOf('i.root');
    expect(ws[0]).toMatchObject({ from: t, to: t + 'i.root'.length });   // replaces the target text only
    expect(conceals(ds).some((c) => c.from === doc.indexOf('[['))).toBe(true);
  });

  it('linkLabel null (zombie / title===filename) → NO title widget, target stays raw', () => {
    // stub returns null for 'plain'
    const doc = 'see [[plain]] ok\n'
              + '\n'
              + 'tail';
    const ds = titleDecosOf(doc, doc.length - 1);
    expect(titleWidgets(ds).length).toBe(0);
  });

  it('aliased [[i.root|label]] → NO title widget (alias shows; substitution is plain-only)', () => {
    const doc = 'see [[i.root|the label]] ok\n'
              + '\n'
              + 'tail';
    const ds = titleDecosOf(doc, doc.length - 1);
    expect(titleWidgets(ds).length).toBe(0);
  });

  it('header link [[i.root#sec]] → NO title widget (header display deferred)', () => {
    const doc = 'see [[i.root#sec]] ok\n'
              + '\n'
              + 'tail';
    const ds = titleDecosOf(doc, doc.length - 1);
    expect(titleWidgets(ds).length).toBe(0);
  });

  it('cursor on the link line reveals raw — NO title widget', () => {
    const doc = 'see [[i.root]] ok\n'
              + '\n'
              + 'tail';
    const ds = titleDecosOf(doc, doc.indexOf('i.root'));
    expect(titleWidgets(ds).length).toBe(0);
  });

  it('no linkLabel facet provided → NO substitution (the default decosOf path is unaffected)', () => {
    const doc = 'see [[i.root]] ok\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.length - 1);   // decosOf omits linkLabel
    expect(widgets(ds, 'HtmlTextWidget').length).toBe(0);
  });

});

describe('live extras: criticmarkup', () => {

  it('conceals the 3-char delimiters off-line (render view)', () => {
    const doc = 'text\n'
              + '{++added++} and {--gone--}\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, 0);
    const insFrom = doc.indexOf('{++');
    const insEnd = doc.indexOf('++}') + 3;
    const cs = conceals(ds).filter((c) => c.from >= insFrom && c.to <= insEnd);
    expect(cs.length).toBe(2);
    expect(cs[0]).toMatchObject({ from: insFrom, to: insFrom + 3 });
    expect(cs[1]).toMatchObject({ from: insEnd - 3, to: insEnd });
  });

  it('shows raw markers when the cursor is on the line', () => {
    const doc = 'text\n'
              + '{++added++}\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf('added'));
    expect(conceals(ds).filter((c) => c.from >= doc.indexOf('{++')).length).toBe(0);
  });

  it('cursor ANYWHERE on the line reveals the markers (full-line reveal)', () => {
    const doc = 'text\n'
              + '{++added++} pad\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf(' pad') + 3);
    expect(conceals(ds).filter((c) => c.from >= doc.indexOf('{++') && c.to <= doc.indexOf('++}') + 3).length).toBe(0);
  });

});

describe('table cell wikilinks (patched atomic table-widget tokenizer)', () => {

  // locks the patch-package change: cells must tokenize [[wikilinks]] —
  // if the patch fails to apply (version bump, regen mistake) this fails
  it('parseCellInline emits wikilink tokens', async () => {
    const { parseCellInline } = await import('@atomic-editor/editor/table-widget');
    const tokens = parseCellInline('see [[i.read]] and [[note|alias]]') as Array<{ type: string; target?: string; alias?: string | null }>;
    const links = tokens.filter((t) => t.type === 'wikilink');
    expect(links.length).toBe(2);
    expect(links[0].target).toBe('i.read');
    expect(links[1].target).toBe('note');
    expect(links[1].alias).toBe('alias');
  });

  it('regular links and text are untouched', async () => {
    const { parseCellInline } = await import('@atomic-editor/editor/table-widget');
    const tokens = parseCellInline('plain [text](https://x.y) words') as Array<{ type: string }>;
    expect(tokens.some((t) => t.type === 'link')).toBe(true);
    expect(tokens.some((t) => t.type === 'wikilink')).toBe(false);
  });

});

describe('live extras: mermaid fences', () => {

  it('a ```mermaid fence becomes one block widget covering the fence', () => {
    const doc = 'above\n'
              + '```mermaid\n'
              + 'graph TD;\n'
              + 'A-->B;\n'
              + '```\n'
              + '\n'
              + 'tail';
    const ms = decosOf(doc, doc.length - 1).filter((d) => d.widget === 'MermaidWidget');
    expect(ms.length).toBe(1);
    expect(ms[0].block).toBe(true);
    expect(doc.slice(ms[0].from, ms[0].to)).toBe(
      '```mermaid\n'
    + 'graph TD;\n'
    + 'A-->B;\n'
    + '```',
    );
  });

  it('reveals the raw fence when the cursor is inside it', () => {
    const doc = 'above\n'
              + '```mermaid\n'
              + 'graph TD;\n'
              + '```\n'
              + '\n'
              + 'tail';
    const inside = doc.indexOf('graph');
    expect(decosOf(doc, inside).filter((d) => d.widget === 'MermaidWidget').length).toBe(0);
  });

  it('other fences are untouched (they belong to atomic)', () => {
    const doc = 'above\n'
              + '```js\n'
              + 'console.log(1);\n'
              + '```\n'
              + '\n'
              + 'tail';
    expect(decosOf(doc, doc.length - 1).filter((d) => d.widget === 'MermaidWidget').length).toBe(0);
  });

});

describe('live extras: caml conceal + alignment', () => {

  // the cursor sits on the run's last line: the run is unfolded (off-cursor it folds,
  // constructs.spec.ts), so the other lines show the concealed + aligned view
  it('prefixed attrs: keys become cells sized to the block max (+2ch)', () => {
    const doc = ': aa :: one\n'
              + ': longkey :: two\n'
              + ': c :: x\n'
              + '\n'
              + 'tail';
    const keys = decosOf(doc, doc.indexOf(': c')).filter((d) => d.cls === 'cm-live-caml-key');
    expect(keys.length).toBe(2);
    // 'longkey' = 7ch → 9ch cells on BOTH lines
    expect(doc.slice(keys[0].from, keys[0].to)).toBe('aa');
    expect(doc.slice(keys[1].from, keys[1].to)).toBe('longkey');
  });

  it('unprefixed attrs conceal + align too', () => {
    const doc = 'aa :: one\n'
              + 'bb :: two\n'
              + 'cc :: x\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf('cc'));
    expect(ds.filter((d) => d.cls === 'cm-live-caml-key').length).toBe(2);
    expect(conceals(ds).length).toBeGreaterThan(0); // the `:: ` plumbing
  });

  it('cursor on an attr line reveals that line only', () => {
    const doc = ': aa :: one\n'
              + ': bb :: two\n'
              + '\n'
              + 'tail';
    const keys = decosOf(doc, 2).filter((d) => d.cls === 'cm-live-caml-key');
    expect(keys.length).toBe(1); // second line still concealed/aligned
    expect(doc.slice(keys[0].from, keys[0].to)).toBe('bb');
  });

  function stopFrom(doc: string, cursor: number, forward: boolean): number | null {
    const state = EditorState.create({
      doc, selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    return findVerticalStop(state, state.field(revealField), cursor, forward);
  }

  it('vertical stop: up from below a $$ block enters the tex BODY (last line end)', () => {
    const doc = 'above\n'
              + '$$\n'
              + 'E=mc^2\n'
              + '$$\n'
              + 'below';
    expect(stopFrom(doc, doc.indexOf('below'), false)).toBe(doc.indexOf('E=mc^2') + 'E=mc^2'.length);
  });

  it('vertical stop: down from above enters the tex BODY (first line start)', () => {
    const doc = 'above\n'
              + '$$\n'
              + 'E=mc^2\n'
              + '$$\n'
              + 'below';
    expect(stopFrom(doc, 2, true)).toBe(doc.indexOf('E=mc^2'));
  });

  it('vertical stop: single-line $$math$$ lands just inside the delimiters', () => {
    const doc = 'above\n'
              + '$$E=mc^2$$\n'
              + 'below';
    expect(stopFrom(doc, 0, true)).toBe(doc.indexOf('$$') + 2);
  });

  it('vertical stop: a trailing space after $$ does not defeat entry', () => {
    const doc = 'above\n'
              + '$$\n'
              + 'E=mc^2\n'
              + '$$ \n'
              + 'below';
    expect(stopFrom(doc, doc.indexOf('below'), false)).not.toBeNull();
  });

  it('vertical stop: a VISIBLE heading between blocks is a stop (never overshot)', () => {
    // the "Math (Katex)" header case: callout above, math below, heading between
    const doc = '> [!note]\n'
              + '> quoted\n'
              + '\n'
              + '# Math (Katex)\n'
              + '$$\n'
              + 'E=mc^2\n'
              + '$$\n'
              + 'below';
    // cursor on the first tex line (math revealed) — Up must stop ON the $$ line?
    // no: from the OPENING $$ line (revealed), Up lands on the blank line, and
    // from the heading, Up enters the callout. The critical case: from the $$
    // line with math COLLAPSED elsewhere — cursor below math, walk up:
    // adjacent line is the closing $$ (covered) → enters math body…
    expect(stopFrom(doc, doc.indexOf('below'), false)).toBe(doc.indexOf('E=mc^2') + 'E=mc^2'.length);
    // …and from the heading line, DOWN enters the math body (first tex line)
    expect(stopFrom(doc, doc.indexOf('# Math'), true)).toBe(doc.indexOf('E=mc^2'));
    // …and from the heading line, UP stops on the blank line (visible), NOT the callout
    const blankPos = doc.indexOf('> quoted') + '> quoted'.length + 1; // start of blank line
    expect(stopFrom(doc, doc.indexOf('# Math'), false)).toBe(blankPos);
    // …and from the blank line, UP enters the callout (its last line, goal col 0)
    expect(stopFrom(doc, blankPos, false)).toBe(doc.indexOf('> quoted'));
  });

  it('vertical stop: plain adjacent lines land at goal column', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    expect(stopFrom(doc, 2, true)).toBe(doc.indexOf('bravo') + 2);
    expect(stopFrom(doc, 0, true)).toBe(doc.indexOf('bravo'));
  });

  it('vertical stop: doc boundaries yield null', () => {
    const doc = 'only';
    expect(stopFrom(doc, 0, true)).toBe(null);
    expect(stopFrom(doc, 0, false)).toBe(null);
  });

  it('verticalStep: when visual motion refuses (stub view), resolves the stop itself', () => {
    const doc = 'alpha\n'
              + 'bravo\n'
              + 'charlie';
    const state = EditorState.create({
      doc, selection: { anchor: 2 }, // col 2 on 'alpha'
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    let dispatched: number | null = null;
    const view = {
      state,
      dispatch: (spec: { selection?: unknown }) => {
        const sel = spec.selection as { head?: number; anchor?: number } | undefined;
        dispatched = sel?.head ?? sel?.anchor ?? null;
      },
    } as unknown as EditorView;
    setLogLevel('debug');
    try {
      expect(verticalStep(true)(view)).toBe(true);
    } finally { setLogLevel('info'); }
    expect(dispatched).toBe(doc.indexOf('bravo') + 2); // next doc line, same column
    // the refused visual motion is reported, not swallowed
    expect(logged('debug')).toContainEqual(expect.objectContaining({
      tag: '[cursor]', args: [expect.stringContaining('visual line motion refused'), expect.anything()],
    }));
  });

  it('Cmd+Left/Right: doc-line edges, never other lines', () => {
    const doc = 'alpha\n'
              + ': key :: value with [[ref]]\n'
              + 'charlie';
    const cursor = doc.indexOf('value') + 2; // mid-attr-line
    const state = EditorState.create({
      doc, selection: { anchor: cursor },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    let dispatched: number | null = null;
    const view = {
      state,
      dispatch: (spec: { selection?: unknown }) => {
        const sel = spec.selection as { head?: number; anchor?: number } | undefined;
        dispatched = sel?.head ?? sel?.anchor ?? null;
      },
    } as unknown as EditorView;
    const lineStart = doc.indexOf(': key');
    const lineEnd = doc.indexOf(']]') + 2;
    expect(lineEdge(false, false)(view)).toBe(true);
    expect(dispatched).toBe(lineStart);
    expect(lineEdge(true, false)(view)).toBe(true);
    expect(dispatched).toBe(lineEnd);
  });

  // E3 decision core — the visual (wrap-aware) branch can't run in an unmeasured
  // view (moveToLineBoundary needs geometry), so the choice is unit-tested here.
  describe('chooseLineEdge (E3 wrap-vs-widget decision)', () => {

    it('accepts the visual boundary when it stays on the current doc line (wrapped-row move)', () => {
      // wrapped row: visual edge (12) sits on the same doc line (3) as the cursor
      expect(chooseLineEdge(40, 12, 3, 3)).toBe(12);
    });

    it('rejects a visual boundary that jumped to another doc line (widget misfire) → doc edge', () => {
      // geometry misfired around a widget: visual (99) landed on doc line 7, not 3
      expect(chooseLineEdge(40, 99, 7, 3)).toBe(40);
    });

    it('falls back to the doc edge when geometry is unavailable (unmeasured view)', () => {
      expect(chooseLineEdge(40, null, null, 3)).toBe(40);
    });

  });

  it('ice-skid guard: stale queued repeats are dropped, fresh presses never', () => {
    // fresh press (not a repeat) — even if the clock lags, never dropped
    expect(isStaleRepeat(false, 'ArrowDown', 0, 10_000)).toBe(false);
    // fresh repeat (editor keeping up) — passes
    expect(isStaleRepeat(true, 'ArrowDown', 1000, 1000 + REPEAT_STALE_MS)).toBe(false);
    // stale repeat (sat in the queue past the threshold) — dropped
    expect(isStaleRepeat(true, 'ArrowDown', 1000, 1001 + REPEAT_STALE_MS)).toBe(true);
    expect(isStaleRepeat(true, 'ArrowUp', 1000, 2000)).toBe(true);
    // non-arrow keys are never touched
    expect(isStaleRepeat(true, 'Backspace', 1000, 9000)).toBe(false);
  });

  it('REGRESSION: wikiattr values (`:type::[[ref]]`) keep their TARGET visible', () => {
    const doc = ':wikiattr::[[someref]]\n'
              + ':k::v\n'
              + '\n'
              + 'tail';
    const ds = decosOf(doc, doc.indexOf(':k'));
    // the [[ ]] marks are concealed (wikilink construct, via caml descending)
    // but the target TEXT must never be swallowed (the old to-first-value bug)
    const t = doc.indexOf('someref');
    for (const c of conceals(ds)) {
      expect(c.to <= t || c.from >= t + 'someref'.length).toBe(true);
    }
    // key cell still applied
    expect(ds.filter((d) => d.cls === 'cm-live-caml-key').length).toBe(1);
  });

});

// the callout/embed widgets innerHTML whatever the host renderer returns —
// revealBundle wrapping that renderer in DOMPurify is what keeps note-derived
// html inert no matter what the host passes (Editor.svelte hands it a raw
// markdown-it render).
describe('liveMarkdownRenderer (revealBundle sanitizes the host renderer)', () => {

  it('strips scripts/handlers from the renderer output the widgets innerHTML', () => {
    const evil = (_m: string): string => '<p>ok</p><img src="x" onerror="alert(1)"><script>alert(2)</script>';
    const state = EditorState.create({ doc: '', extensions: [lang, ...revealBundle(evil, embedSource)] });
    const renderer = state.facet(liveMarkdownRenderer);
    expect(renderer).not.toBeNull();
    const out: string = renderer!('anything');
    expect(out).toContain('<p>ok</p>');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('<script');
  });

});
