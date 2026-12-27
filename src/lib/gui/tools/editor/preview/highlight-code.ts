/**
 * syntax-highlight a fenced code block for the markdown PREVIEW.
 *
 * Reuses the editor's stack: @lezer/highlight's `highlightCode` over the language's
 * lezer parser (resolved from @codemirror/language-data, the same registry the editor's
 * `codeLanguages` uses). Emits @lezer/highlight's STABLE `tok-*` classes — the preview
 * CSS maps those to the same `--wb-syntax-*` vars `wbHighlightStyle` uses, so the preview
 * and the live editor stay color-synced through one source (the vars), with no duplicated
 * theme and no reliance on CM's editor-scoped generated classes.
 *
 * Async: lezer language parsers load on demand (like the mermaid pipeline). Returns null
 * when the language isn't recognized — the caller leaves the plain (escaped) code
 */
import { highlightCode, classHighlighter } from '@lezer/highlight';
import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';

// escapeHTML = the single canonical render-boundary escape (twine-utils). Code text lands in
// TEXT positions today, but a quote-less escape would be a breakout landmine in an attribute.
import { twine } from '@wikibonsai/synth-core';

export async function highlightCodeToHtml(code: string, langName: string): Promise<string | null> {
  // exact name/alias match only (no fuzzy — it substring-matches nonsense names to a language)
  const desc: LanguageDescription | null = LanguageDescription.matchLanguageName(languages, langName, false);
  if (!desc) return null;
  const support = await desc.load();
  const tree = support.language.parser.parse(code);
  let html = '';
  highlightCode(
    code,
    tree,
    classHighlighter,
    (text: string, classes: string): void => {
      html += classes ? `<span class="${classes}">${twine.escapeHTML(text)}</span>` : twine.escapeHTML(text);
    },
    (): void => { html += '\n'; },
  );
  return html;
}
