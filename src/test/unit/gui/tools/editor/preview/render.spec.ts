import { describe, it, expect } from 'vitest';
import MarkdownIt from 'markdown-it';
import camlPlugin, { type CamlOptionOverrides } from '@wikibonsai/markdown-it-caml';
import wikirefsPlugin, { type WikiRefsOptionOverrides } from '@wikibonsai/markdown-it-wikirefs';
import markPlugin from 'markdown-it-mark';
import githubAlertsPlugin from 'markdown-it-github-alerts';
import katexPlugin from '@vscode/markdown-it-katex';
import criticmarkupPlugin from '$lib/gui/markdown/criticmarkup';
import { cleanPreviewHtml, renderPreviewHtml, type PreviewDeps } from '$lib/gui/tools/editor/preview/render';
import { logged } from '../../../../fixtures/logged';

/**
 * build a markdown-it like setupMarkdownIt but WITHOUT the Tauri import (convertFileSrc),
 * so these run in the node test env. Same caml-before-wikirefs order + stub resolvers
 */
function testMd(resolveMkdnHeader?: (fname: string, header: string) => boolean | undefined): MarkdownIt {
  const md: MarkdownIt = new MarkdownIt({ html: false });
  md.use(markPlugin);
  md.use(githubAlertsPlugin);
  md.use(katexPlugin);
  md.use(criticmarkupPlugin);
  md.use(camlPlugin as unknown as MarkdownIt.PluginWithOptions<CamlOptionOverrides>, {});
  md.use(wikirefsPlugin as unknown as MarkdownIt.PluginWithOptions<WikiRefsOptionOverrides>, {
    resolveHtmlHref: (_e: any, f: string) => (f === 'zombie' ? undefined : '/' + f),
    resolveHtmlText: (_e: any, f: string) => f.replace(/-/g, ' '),
    // env-first wrapper, as setupMarkdownIt wires makeResolveMkdnHeader
    resolveMkdnHeader: (_e: any, f: string, h: string) => resolveMkdnHeader ? resolveMkdnHeader(f, h) : undefined,
    resolveEmbedContent: (e: any, f: string) => {
      const raw: string | undefined = e?.embeds?.[f];
      return raw != null ? md.render(raw, { ...e, embeds: {} }) : undefined;
    },
  });
  // mermaid fence rule (as in setupMarkdownIt)
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, opts, env, self) =>
    tokens[idx].info.trim().toLowerCase() === 'mermaid'
      ? `<pre class="mermaid">${md.utils.escapeHtml(tokens[idx].content)}</pre>`
      : defaultFence(tokens, idx, opts, env, self);
  return md;
}

function deps(md: MarkdownIt): PreviewDeps {
  return {
    md,
    openAttr: 'open',
    describe: (f: string) => ({ uri: f === 'zombie' ? null : '/vault/' + f + '.md' } as any),
    read: async (_uri: string): Promise<{ content: string }> => ({
      content: '# Embedded\n'
             + '\n'
             + 'body **bold**.',
    }),
  };
}

// the two-anchor contract through the APP pipeline (setupMarkdownIt-shaped md +
// renderPreviewHtml): pins the resolveMkdnHeader WIRING, not just the parser.
describe('invalid header renders the two-anchor split (preview pane)', () => {

  it('resolver false: fragment-less file anchor + invalid header anchor', () => {
    const md = testMd(() => false);
    const html = renderPreviewHtml('see [[note#missing sec]].', deps(md)) as string;
    expect(html).toContain('<a class="wiki link" href="/note" data-href="/note">note</a>');
    expect(html).toContain('<a class="wiki header invalid" href="/note#missing-sec" data-href="/note#missing-sec">#missing sec</a>');
  });

  it('resolver true: single valid anchor, fragment in the href', () => {
    const md = testMd(() => true);
    const html = renderPreviewHtml('see [[note#real sec]].', deps(md)) as string;
    expect(html).toContain('href="/note#real-sec"');
    expect(html).not.toContain('wiki header invalid');
  });

  it('resolver absent (no index to ask): renders unchanged — never guesses', () => {
    const md = testMd();
    const html = renderPreviewHtml('see [[note#whatever]].', deps(md)) as string;
    expect(html).toContain('href="/note#whatever"');
    expect(html).not.toContain('wiki header invalid');
  });

});

describe('cleanPreviewHtml', () => {

  it('injects the attrbox fold button into the attrbox', () => {
    const html: string = cleanPreviewHtml('<aside class="attrbox"><dl></dl></aside>');
    expect(html).toContain('<button class="attrbox-toggle"');
  });

  it('leaves non-attrbox html untouched', () => {
    expect(cleanPreviewHtml('<p>hi</p>')).toBe('<p>hi</p>');
  });

});

describe('renderPreviewHtml (sync — no embeds)', () => {

  it('renders a live wikilink as a resolved anchor', () => {
    const out = renderPreviewHtml('see [[my-note]].', deps(testMd()));
    expect(typeof out).toBe('string');
    expect(out as string).toContain('<a class="wiki link" href="/my-note" data-href="/my-note">my note</a>');
  });

  it('renders a zombie wikilink as invalid (no href)', () => {
    const out = renderPreviewHtml('see [[zombie]].', deps(testMd())) as string;
    expect(out).toContain('class="wiki link invalid"');
    expect(out).not.toContain('href="/zombie"');
  });

  it('renders a single caml attrbox (wikirefs stands down) with the fold button', () => {
    const out = renderPreviewHtml(': cites :: [[my-note]]\n', deps(testMd())) as string;
    expect((out.match(/<aside class="attrbox">/g) || []).length).toBe(1);
    expect(out).toContain('key__cites');
    expect(out).toContain('<button class="attrbox-toggle"');
  });

  it('renders ==highlight== as <mark>', () => {
    const out = renderPreviewHtml('a ==hi== b', deps(testMd())) as string;
    expect(out).toContain('<mark>hi</mark>');
  });

  it('renders `> [!NOTE]` as a callout alert', () => {
    const out = renderPreviewHtml(
      '> [!NOTE]\n'
    + '> heads up',
      deps(testMd()),
    ) as string;
    expect(out).toContain('markdown-alert markdown-alert-note');
    expect(out).toContain('heads up');
  });

  it('renders $inline$ math via katex', () => {
    const out = renderPreviewHtml('mass-energy $E=mc^2$', deps(testMd())) as string;
    expect(out).toContain('class="katex"');
  });

  it('renders ```mermaid as a <pre class="mermaid"> placeholder (not a code block)', () => {
    const out = renderPreviewHtml(
      '```mermaid\n'
    + 'graph TD;A-->B;\n'
    + '```',
      deps(testMd()),
    ) as string;
    expect(out).toContain('<pre class="mermaid">');
    expect(out).toContain('graph TD');
  });

  it('renders CriticMarkup ins/del/mark/comment + substitution', () => {
    const md = testMd();
    expect(renderPreviewHtml('a {++add++} b', deps(md)) as string).toContain('<ins class="critic">add</ins>');
    expect(renderPreviewHtml('a {--cut--} b', deps(md)) as string).toContain('<del class="critic">cut</del>');
    // {==...==} must NOT be eaten by markdown-it-mark's ==highlight==
    const hl = renderPreviewHtml('a {==hi==} b', deps(md)) as string;
    expect(hl).toContain('<mark class="critic">hi</mark>');
    const sub = renderPreviewHtml('a {~~old~>new~~} b', deps(md)) as string;
    expect(sub).toContain('<del class="critic">old</del><ins class="critic">new</ins>');
  });

});

// sanitization: markdown-it runs html:false, but plugin/renderer output is still
// note-derived — DOMPurify in safeRender is the last line before the {@html} sink
// (MarkdownPreview). The evil-md mock forces the branch a well-behaved pipeline can't.
describe('sanitization (DOMPurify in safeRender)', () => {

  function evilMd(html: string): MarkdownIt {
    return { render: (): string => html } as unknown as MarkdownIt;
  }

  it('strips a <script> that leaks through the render pipeline', () => {
    const out = renderPreviewHtml('x', deps(evilMd('<p>ok</p><script>alert(1)</script>'))) as string;
    expect(out).not.toContain('<script');
    expect(out).toContain('<p>ok</p>');
  });

  it('strips inline event handlers but keeps the element', () => {
    const out = renderPreviewHtml('x', deps(evilMd('<img src="x" onerror="alert(1)">'))) as string;
    expect(out).not.toContain('onerror');
    expect(out).toContain('<img');
  });

  it('render throw → <pre> fallback shows the raw source inert (escaped, no live elements)', () => {
    // the fallback escapes via wikirefs' canonical 5-char escapeHTML, then DOMPurify
    // re-serializes: markup-significant chars stay escaped; text-position quotes are
    // canonically unescaped by the DOM round-trip (inert there) — don't pin them.
    const bad: MarkdownIt = { render: (): never => { throw new Error('boom'); } } as unknown as MarkdownIt;
    const out = renderPreviewHtml('a "quote" & <tag onload="x"> \'tick\'', deps(bad)) as string;
    expect(out).toContain('<pre>');
    expect(out).toContain('&amp; &lt;tag');
    expect(out).not.toContain('<tag');
    expect(out).not.toMatch(/<[^>]+onload/);
  });

});

describe('renderPreviewHtml (async — embeds pre-loaded)', () => {

  it('a refused embed read still renders: the embed is left out', async () => {
    const out = await renderPreviewHtml('![[my-note]]', {
      ...deps(testMd()),
      read: async (): Promise<{ content: string }> => { throw new Error('the index is refused'); },
    });
    expect(out).not.toContain('Embedded');
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[preview]', args: [expect.stringContaining("embed 'my-note' unreadable"), expect.any(Error)],
    }));
  });

  it('a media embed is not read as text and logs nothing', async () => {
    const reads: string[] = [];
    const html: string = await renderPreviewHtml('![[chart-web.png]]', {
      ...deps(testMd()),
      describe: (f: string) => ({ uri: '/vault/_media/img/chart/' + f, media: 'image' } as any),
      read: async (uri: string): Promise<{ content: string }> => {
        reads.push(uri);
        throw new Error(`read: "${uri}" is media, not text`);
      },
    });
    expect(html).toContain('chart-web.png');
    expect(reads).toEqual([]);
    expect(logged('warn')).toEqual([]);
  });

  it('inlines rendered embed content', async () => {
    const out = renderPreviewHtml('![[my-note]]', deps(testMd()));
    expect(out).toBeInstanceOf(Promise);
    const html: string = await (out as Promise<string>);
    expect(html).toContain('embed-wrapper');
    expect(html).toContain('<strong>bold</strong>'); // embed content was rendered, not raw
  });

});

describe('renderPreviewHtml: a render that throws', () => {

  it('FAILURE: shows the escaped source and logs the original error', async () => {
    const md: MarkdownIt = { render: (): string => { throw new Error('plugin blew up'); } } as unknown as MarkdownIt;
    const html: string = await renderPreviewHtml('<b>raw</b> [[x]]', deps(md));
    expect(html).toContain('<pre>&lt;b&gt;raw&lt;/b&gt; [[x]]</pre>');
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[preview]',
      args: expect.arrayContaining([expect.objectContaining({ message: 'plugin blew up' })]),
    }));
  });

});
