/**
 * language resolution — map a filename to its CodeMirror language stack by
 * extension. Extracted from CodeMirrorEditor.svelte (the `getLanguageExtensions`
 * seam) so the language-assembly subsystem stands on its own; the component keeps
 * only the settings-driven `createExtensions()` controller glue that calls this.
 *
 *   - .yaml / .yml → yaml
 *   - .toml        → the local toml StreamLanguage
 *   - everything else → the wiki-markdown stack (yamlFrontmatter-wrapped markdown
 *     with GFM + the wibomd extensions + wikirefs + caml)
 */
import type { Extension } from '@codemirror/state';
import { twine } from '@wikibonsai/synth-core';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml';
import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { wibomdExtensions } from './constructs';
import { tomlLanguage } from './toml';
import { wikirefs, caml } from './index';
import { markdownEnclosureData, markdownCommentData } from '../cm-close-brackets';
import { frontmatterValueHighlight, frontmatterValueTheme } from '../cm-frontmatter-values';

export function resolveLanguageExtensions(fname: string): Extension[] {
  const ext: string = twine.getFileExt(fname);
  switch (ext) {
    case '.yaml':
    case '.yml':
      return [yaml()];
    case '.toml':
      return [tomlLanguage];
    default: {
      // wiki-markdown language support, reused for BOTH the top-level doc and
      // nested ```markdown fences so wikirefs/caml highlight identically inside
      // fences. mdDesc.load() returns this same support (cached), so a ```markdown
      // fence re-nests our markdown — headings/bold AND [[wikilinks]]/caml all
      // highlight. mdDesc is listed first so it wins over language-data's stock
      // markdown; other languages fall through to `languages`.
      // mdDesc's load closure runs after mdSupport is bound below, so the forward
      // reference is safe; const keeps the support object single-assignment.
      const mdDesc = LanguageDescription.of({
        name: 'markdown',
        alias: ['md', 'mkdn', 'markdown'],
        load: () => Promise.resolve(mdSupport),
      });
      const mdSupport: ReturnType<typeof markdown> = markdown({
        codeLanguages: [mdDesc, ...languages],
        // caml owns the :key::value attr block and delegates the VALUE to the inline
        // parsers, so wikirefs' block wikiattr parser is disabled (attrs.enable:false)
        // — wikirefs' INLINE [[ref]] parser renders the values instead. This matches
        // markdown-it-caml's "caml uses wikirefs to build the wikiattr a tags".
        //
        // NO resolveHtmlHref: zombie/valid is NOT decided at parse time (that bakes
        // caudex state into the tree, so it flips on refocus). Refs parse as
        // WikiLinkTarget; the wikibonsai() ViewPlugin colors zombie vs valid from LIVE
        // caudex (isZombie below), rebuilding on caudexChangedEffect.
        // GFM (tables / task-lists / strikethrough / autolink) + the WB extensions (==highlight==,
        // $math$, [!callout], frontmatter) — parity with the markdown-it preview. wikirefs/caml
        // come last so they win on `[[` / `:`.
        // raw HTML is text, as in the preview (markdown-it html:false). otherwise a tag alone
        // on a line opens an HTML block that hides the lines below it, embeds included, and a
        // tag hides the wikirefs in its attributes.
        extensions: [GFM, { remove: ['HTMLBlock', 'HTMLTag'] }, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()],
      });
      // auto-close enclosures in markdown — the standard set PLUS backticks (code
      // spans/fences), which CodeMirror's default closeBrackets() set omits. The global
      // closeBrackets() in createExtensions() consumes this language-data facet
      // (attached to the MARKDOWN language, so it still applies inside Body).
      //
      // yamlFrontmatter wraps the doc: Frontmatter(DashLine·yaml·DashLine) + Body,
      // with our wiki-markdown mounted under Body via parseMixed — real yaml
      // highlighting in the fm region; everything markdown is untouched. (This
      // supersedes the old lang/constructs/frontmatter.ts fence-marker, which
      // never fired once the wrapper hid the doc-top `---` from markdown — deleted.)
      return [yamlFrontmatter({ content: mdSupport }), markdownEnclosureData(mdSupport.language), markdownCommentData(mdSupport.language), frontmatterValueHighlight, frontmatterValueTheme];
    }
  }
}
