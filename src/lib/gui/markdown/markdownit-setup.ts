/**
 * build a `markdown-it` instance configured with the WikiBonsai extensions
 * (markdown-it-caml + markdown-it-wikirefs) plus GFM extras (front-matter, task-lists),
 * used to render the editor preview pane, the live editor widgets and hover previews.
 *
 * markdown-it is INSTANCE-based, so this returns the instance;
 * callers hold it (see preview/render.ts + HoverHost). Because markdown-it is SYNCHRONOUS,
 * embed content can't be fetched during render — the caller pre-loads it into the render
 * `env` (env.embeds: fname -> raw markdown) and resolveEmbedContent renders it inline.
 *
 * caml/wikiref hand-off (see caml-wikiref-handoff): caml owns the attrbox and emits string
 * spans for wiki values; the co-registered wikirefs plugin — registered AFTER caml so it
 * detects caml's attrbox rule and STANDS DOWN — upgrades those spans to resolved links and
 * renders body wikilinks + embeds
 */

import MarkdownIt from 'markdown-it';
import type Renderer from 'markdown-it/lib/renderer';
import type Token from 'markdown-it/lib/token';
import frontMatterPlugin from 'markdown-it-front-matter';
import taskListsPlugin from 'markdown-it-task-lists';
import markPlugin from 'markdown-it-mark';
import githubAlertsPlugin from 'markdown-it-github-alerts';
import katexPlugin from '@vscode/markdown-it-katex';
import { convertFileSrc } from '@tauri-apps/api/core';

import { twine, wikirefs } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';
import wikirefsPlugin, { type WikiRefsOptionOverrides } from '@wikibonsai/markdown-it-wikirefs';
import camlPlugin, { type CamlOptionOverrides } from '@wikibonsai/markdown-it-caml';

import criticmarkupPlugin from '$lib/gui/markdown/criticmarkup';

export interface MarkdownItSetupDeps {
  /**
   * the one resolved-target descriptor (state/uri/title/type) every surface projects —
   * caudex.describeRef
   */
  describe: (fname: string) => synthesis.ResolvedNode;
  vaultPath: () => string;
  /** the global link-label mode (settings.wikilinks.linkDisplay), read live. Omitted → title */
  linkDisplay?: () => wikirefs.HtmlTextMode | undefined;
  /**
   * header-level existence (caudex-backed, makeResolveMkdnHeader): false = valid file,
   * invalid header → the plugin renders the two-anchor split natively
   */
  resolveMkdnHeader?: (fname: string, header: string) => boolean | undefined;
}

/** per-render environment threaded through `md.render(mkdn, env)` */
export interface RenderEnv {
  /**
   * pre-loaded embed contents (fname -> raw markdown), rendered inline by resolveEmbedContent.
   * markdown-it is sync, so the caller must async-load these BEFORE calling render (see render.ts)
   */
  embeds?: Record<string, string>;
}

export function setupMarkdownIt(deps: MarkdownItSetupDeps): MarkdownIt {
  const { describe, vaultPath, linkDisplay } = deps;

  const md: MarkdownIt = new MarkdownIt({
    html: false,       // secure default: raw inline HTML renders as text (aligns w/ future DOMPurify)
    linkify: true,     // GFM-style autolinking of bare URLs
    typographer: false,
  });

  // GFM extras (order-independent of the wiki pair)
  md.use(frontMatterPlugin, (): void => { /* strip only — frontmatter is scan/CAML's job, not rendered */ });
  md.use(taskListsPlugin);
  // extended syntaxes: ==highlight== (mark) + GitHub/Obsidian `> [!NOTE]` callouts (alerts)
  // + $inline$ / $$block$$ math (katex; needs katex.min.css — imported in MarkdownPreview).
  md.use(markPlugin);
  md.use(githubAlertsPlugin);
  md.use(katexPlugin);
  md.use(criticmarkupPlugin);   // {++ins++} {--del--} {==mark==} {>>comment<<} {~~a~>b~~}

  // WikiBonsai pair — caml BEFORE wikirefs so wikirefs detects caml's attrbox rule and stands
  // down (caml owns the attrbox; wikirefs resolves its wiki values + renders body refs/embeds).
  // the parser packages type their plugins against their own @types/mdurl copy, so each
  // plugin casts to this app's MarkdownIt; at runtime it is the same instance
  md.use(camlPlugin as unknown as MarkdownIt.PluginWithOptions<CamlOptionOverrides>, {});
  // link text obeys the global display mode (title vs filename); markdown-it threads an env,
  // which this resolver ignores, so wrap the (fname) => string resolver per the plugin's shape.
  const resolveHtmlText = wikirefs.getHtmlTextResolver((f: string) => describe(f).title, linkDisplay);
  md.use(wikirefsPlugin as unknown as MarkdownIt.PluginWithOptions<WikiRefsOptionOverrides>, {
    // href is the VERBATIM fname (never navigated — clicks are intercepted; the href only
    // round-trips the target so previewLinkFname recovers it exactly). media -> Tauri asset uri.
    resolveHtmlHref: (_env: RenderEnv, fname: string): string | undefined => {
      // the INDEX's media test (canonical wikirefs extensions) — never a dot
      // heuristic: a NOTE target containing a dot (doctype prefixes, 'vol. 2',
      // …) was routed here and hover got 'click to create: asset://…'
      if (wikirefs.isMedia(fname)) {
        // media nodes are indexed with their real uri (media-index, 2026-08-31) —
        // resolve through the descriptor; vault-root join is only the fallback
        // for unindexed files (the old guess, wrong for _media/ subdirs)
        const abs: string = describe(fname).uri || (vaultPath() + '/' + fname);
        return convertFileSrc(abs);
      }
      return describe(fname).uri ? '/' + fname.trim() : undefined;   // zombie/void -> undefined (invalid)
    },
    resolveHtmlText: (_env: RenderEnv, fname: string): string => resolveHtmlText(fname),
    resolveDocType: (_env: RenderEnv, fname: string): string => describe(fname).type ?? '',
    resolveMkdnHeader: (_env: RenderEnv, fname: string, header: string): boolean | undefined =>
      deps.resolveMkdnHeader ? deps.resolveMkdnHeader(fname, header) : undefined,
    // sync: content is pre-loaded into env.embeds (render.ts) and rendered inline. Render with a
    // FRESH env, NOT a spread of the parent's — markdown-it-caml ACCUMULATES attrs onto env, so
    // sharing it made each embed's attrbox stack the enclosing doc's (and prior embeds') values.
    // A clean env gives each embed only its own attrbox. (One level: nested embeds have no
    // pre-loaded content, so they fall to the plugin's errorContent — no recursion.)
    // `![[fname#header]]` renders that header's section; a missing header gets errorContent
    resolveEmbedContent: (env: RenderEnv, fname: string, hText?: string): string | undefined => {
      const raw: string | undefined = env?.embeds?.[fname];
      const section: string | undefined = (raw != null) && hText ? twine.getHeaderSection(hText, raw) : raw;
      return section != null ? md.render(section, {}) : undefined;
    },
  });

  // ```mermaid fences -> a <pre class="mermaid"> placeholder. mermaid is a RUNTIME SVG library
  // (not a render-time formatter like katex), so MarkdownPreview lazy-loads it and renders these
  // after the html lands. Other languages fall through to the default code-fence renderer.
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, opts, env, self): string => {
    if (tokens[idx].info.trim().toLowerCase() === 'mermaid') {
      return `<pre class="mermaid">${md.utils.escapeHtml(tokens[idx].content)}</pre>`;
    }
    return defaultFence(tokens, idx, opts, env, self);
  };

  // stamp each heading with its 0-indexed SOURCE line (markdown-it `token.map`) so the PREVIEW
  // pane can scroll to it on an outline/search jump: rendered HTML otherwise has no line↔element
  // map, and preview mode has no CodeMirror view to drive the scroll (see MarkdownPreview).
  const defaultHeadingOpen: Renderer.RenderRule = md.renderer.rules.heading_open
                                               ?? ((tokens, idx, opts, _env, self): string => self.renderToken(tokens, idx, opts));
  const headingOpen: Renderer.RenderRule = (tokens, idx, opts, env, self): string => {
    const tok: Token = tokens[idx];
    if (tok.map) tok.attrSet('data-line', String(tok.map[0]));
    return defaultHeadingOpen(tokens, idx, opts, env, self);
  };
  md.renderer.rules.heading_open = headingOpen;

  return md;
}
