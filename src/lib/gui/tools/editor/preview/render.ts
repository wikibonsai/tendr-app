/**
 * editor preview RENDER half (the cache half lives in ./cache.ts): markdown -> HTML via
 * markdown-it (the configured instance comes from $lib/gui/markdown/markdownit-setup).
 *
 * THE single boundary where preview HTML is produced + post-processed — the choke-point where
 * DOMPurify sanitization is wired (safeRender) and queued markdown extensions plug in.
 * markdown-it is SYNCHRONOUS,
 * so embeds (which need other files' content) are pre-loaded here: scan the source for
 * `![[fname]]`, async-read each target's raw markdown into the render `env`, then render
 * synchronously (the wikirefs plugin renders env.embeds inline). Post-processing is now thin —
 * the caml/wikirefs plugins emit resolved anchors + the attrbox directly — so we only inject
 * the app's attrbox-fold button + flag the OS-openable `open` attr
 */
import type MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';

import { twine } from '@wikibonsai/synth-core';
import type * as synthesis from '@wikibonsai/synth-core';

import type { RenderEnv } from '$lib/gui/markdown/markdownit-setup';
import { PURIFY_CONFIG } from '$lib/gui/markdown/sanitize';
import { log } from '$lib/system/logger';

const rlog = log.scope('preview');

export interface PreviewDeps {
  /** the configured markdown-it instance (see setupMarkdownIt) */
  md: MarkdownIt;
  /**
   * config.openAttr() — the attr whose URI value is
   * OS-openable (cmd/ctrl-click -> shell.openExternal)
   */
  openAttr: string;
  /** resolved-target descriptor — used to resolve an embed target to its file uri */
  describe: (fname: string) => synthesis.ResolvedNode;
  /** async raw-markdown load for an embed target (markdown-it renders it inline, sync) */
  read: (uri: string) => Promise<{ content: string }>;
}

/** wikiembed targets in the source: `![[fname]]`, `![[fname#header]]`, `![[fname|label]]` */
const EMBED_RE: RegExp = /!\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g;

/** post-process markdown-it output: inject the attrbox-fold button */
export function cleanPreviewHtml(html: string): string {
  // inject the attrbox fold arrow as a REAL button (the CSS arrow was a pseudo-element,
  // which can't take its own clicks) — only IT toggles the attrbox fold.
  html = html.replace(/<aside class="attrbox">/g,
    '<aside class="attrbox"><button class="attrbox-toggle" type="button" title="Toggle attributes" aria-label="Toggle attributes"></button>');
  return html;
}

/** collect `![[fname]]` targets -> their raw markdown, so the sync render can inline them */
async function loadEmbeds(mkdn: string, deps: PreviewDeps): Promise<Record<string, string>> {
  const embeds: Record<string, string> = {};
  const names: Set<string> = new Set<string>();
  for (const m of mkdn.matchAll(EMBED_RE)) names.add(m[1].trim());
  await Promise.all([...names].map(async (fname: string): Promise<void> => {
    const target: synthesis.ResolvedNode = deps.describe(fname);
    if (!target.uri) return;                            // zombie/void embed -> plugin errorContent
    if (target.media) return;                           // media renders by its asset src, never as text
    try {
      embeds[fname] = (await deps.read(target.uri)).content;
    } catch (e: unknown) {
      rlog.warn(`embed '${fname}' unreadable; rendering the embed as missing:`, e);
    }
  }));
  return embeds;
}

/**
 * sanitize the produced HTML before it reaches the {@html} sink: markdown-it runs
 * html:false, but plugin and renderer output is still note-derived. the throw-fallback
 * escapes the raw source (5-char escapeHTML) so it also passes through sanitize
 */
function safeRender(mkdn: string, env: RenderEnv, deps: PreviewDeps): string {
  let html: string;
  try { html = cleanPreviewHtml(deps.md.render(mkdn, env)); }
  catch (e: unknown) {
    rlog.warn('preview render failed; showing the escaped source:', e);
    html = '<pre>' + twine.escapeHTML(mkdn) + '</pre>';
  }
  return DOMPurify.sanitize(html, PURIFY_CONFIG);
}

/**
 * THE preview-HTML production point. Synchronous when the note has no embeds; otherwise returns
 * a Promise (embed contents are pre-loaded async, then rendered sync). Callers handle both
 * (see Editor.renderPreview + MarkdownPreview)
 */
export function renderPreviewHtml(mkdn: string, deps: PreviewDeps): string | Promise<string> {
  if (!mkdn.includes('![[')) return safeRender(mkdn, {}, deps);   // no embeds -> stay synchronous
  return loadEmbeds(mkdn, deps).then((embeds: Record<string, string>): string =>
                                       safeRender(mkdn, { embeds }, deps)
                                     );
}
