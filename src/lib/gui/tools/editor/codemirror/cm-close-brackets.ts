/**
 * auto-closing enclosures for the markdown editor.
 *
 * CodeMirror's `closeBrackets()` extension auto-closes a pair when you type an opening
 * enclosure (and skips over / deletes the pair intelligently), but the SET of pairs it
 * knows about comes from the `closeBrackets` language-data facet. If the active language
 * declares none, `closeBrackets()` falls back to a default of `( [ { ' "`
 * (see `@codemirror/autocomplete`).
 *
 * `@codemirror/lang-markdown` declares no `closeBrackets` data, so we inherited that
 * default — which OMITS the backtick, markdown's code-span / fence delimiter. This module
 * declares the enclosure set explicitly for markdown so it's intentional and controllable,
 * and adds the backtick: `` ` `` → `` `|` `` (and the ```` ``` ```` fence) now auto-close
 * like every other pair. (`[[`→`]]` wikilinks already fall out of the `[` pair typed twice.)
 */
import type { Extension } from '@codemirror/state';
import type { Language } from '@codemirror/language';

/**
 * the enclosures the markdown editor auto-closes. superset of CodeMirror's default
 * (`( [ { ' "`) plus the backtick for code spans / fences
 */
export const MARKDOWN_ENCLOSURES: readonly string[] = ['(', '[', '{', '\'', '"', '`'];

/**
 * language-data extension telling `closeBrackets()` which enclosures to auto-pair in
 * markdown. Attach alongside the markdown `LanguageSupport`, keyed on its `.language`
 */
export function markdownEnclosureData(language: Language): Extension {
  return language.data.of({ closeBrackets: { brackets: [...MARKDOWN_ENCLOSURES] } });
}

/**
 * language-data extension telling `toggleComment` (⌘/, bound by defaultKeymap) that markdown
 * comments are the HTML block form `<!-- … -->`. Markdown has no line comment, so only `block`
 * is declared — toggleComment wraps/unwraps the selection. Attach on the markdown `.language`
 */
export function markdownCommentData(language: Language): Extension {
  return language.data.of({ commentTokens: { block: { open: '<!--', close: '-->' } } });
}
