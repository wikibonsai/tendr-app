/**
 * inline `#tag` syntax — THE single definition of what counts as a tag, shared by the
 * Tags view's index (tools/tags/tag-index) and the editor's highlighter (codemirror/
 * cm-tags) so the two can never disagree. Lives here in markdown/ (neutral ground beside
 * the other inline-syntax/render concerns) rather than inside either tool.
 *
 * Tags are app-local — WikiBonsai has no #tag primitive (typed CAML attrs / wikilinks are
 * the structured channel); a #tag is a plain string LABEL, nothing resolves or links.
 * See design--tags for the models weighed
 */

/**
 * a `#` immediately followed by a letter, then word chars / `-` / nested `/`. The
 * leading boundary (start-of-line OR whitespace) is what keeps this off:
 *   - headings          — `# Heading` has a SPACE after the #
 *   - header wikilinks   — `[[note#header]]` — the # is preceded by a letter
 *   - url fragments      — `example.com#frag`
 */
export const TAG_RE: RegExp = /(?:^|\s)(#[A-Za-z][\w/-]*)/g;
