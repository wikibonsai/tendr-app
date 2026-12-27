/**
 * the CodeMirror theme — WikiBonsai highlight style and editor theme.
 *
 * Uses CSS variables for theme-awareness (light/dark)
 */

import { HighlightStyle } from '@codemirror/language';
import { EditorView, GutterMarker, gutterLineClass } from '@codemirror/view';
import { StateField, RangeSet } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import type { Extension } from '@codemirror/state';
import { zombieTag } from '@wikibonsai/lezer-wikirefs';
import { highlightTag, mathTag, calloutTags, criticTags, taskTag } from './lang/constructs';

export const wbHighlightStyle = HighlightStyle.define([
  // structure
  // headings: brown + bold at EVERY level, sized per level. each level repeats the
  // full spec on purpose — lezer matches the most-specific tag rule and STOPS, so a
  // size-only heading1 rule would drop the color/weight (h1–h3 would lose the brown).
  { tag: tags.heading,  fontWeight: 'bold', color: 'var(--wb-syntax-heading)' },
  { tag: tags.heading1, fontWeight: 'bold', color: 'var(--wb-syntax-heading)', fontSize: '1.4em' },
  { tag: tags.heading2, fontWeight: 'bold', color: 'var(--wb-syntax-heading)', fontSize: '1.25em' },
  { tag: tags.heading3, fontWeight: 'bold', color: 'var(--wb-syntax-heading)', fontSize: '1.12em' },
  // list container — a touch of color so nested structure is legible. MUST be declared
  // BEFORE emphasis/strong/links/code: the markdown grammar's `BulletList/...` propagates
  // `tags.list` to EVERY descendant, so bold/italic/etc. inside a list carry both their
  // own tag AND tags.list. Since the later-declared rule wins the equal-specificity tie,
  // declaring list here lets those specific tags win — else bold/italic in a list (and in
  // its lazy-continuation prose) turned caml-value teal.
  { tag: tags.list, color: 'var(--wb-syntax-caml-val)' },
  // content / containers — declared EARLY (before emphasis/strong/links/code, same
  // rule as list above) so every specific tag below wins the equal-specificity
  // cascade when it co-occurs on one span: `Blockquote/...` propagates tags.quote to
  // EVERY descendant, so bold/italic/code inside a blockquote carry both their own
  // tag AND tags.quote; the later-declared rule wins the tie. (These used to sit
  // below emphasis/strong/monospace — which is why emphasis inside blockquotes
  // rendered as plain quote styling.)
  { tag: tags.content, color: 'var(--wb-text-color)' },
  { tag: tags.contentSeparator, color: 'var(--wb-accent-text-color)' },
  { tag: tags.quote, color: 'var(--wb-accent-text-color)', fontStyle: 'italic' },
  // emphasis: bold/italic tinted orange (like most IDEs) + weight/slant.
  { tag: tags.emphasis, fontStyle: 'italic', color: 'var(--wb-syntax-em)' },
  { tag: tags.strong, fontWeight: 'bold', color: 'var(--wb-syntax-em)' },
  // strikethrough: red + line-through
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--wb-syntax-strike)' },
  // standard weblinks — traditional blue + underline, DISTINCT from the GREEN
  // [[wikilinks]] (which are colored by the wikibonsai ViewPlugin, not here).
  { tag: [tags.link, tags.url], color: 'var(--wb-syntax-url)', textDecoration: 'underline' },
  // inline + fenced code: colored (and a faint pill bg for inline) so code reads as
  // code, not prose. themes can override --wb-syntax-code / --wb-syntax-code-bg.
  { tag: tags.monospace, fontFamily: 'monospace', color: 'var(--wb-syntax-code)', backgroundColor: 'var(--wb-syntax-code-bg)', borderRadius: '3px' },
  // comments
  { tag: tags.comment, color: 'var(--wb-accent-text-color)' },
  { tag: tags.lineComment, color: 'var(--wb-accent-text-color)' },
  { tag: tags.blockComment, color: 'var(--wb-accent-text-color)' },
  { tag: tags.docComment, color: 'var(--wb-accent-text-color)' },
  { tag: tags.processingInstruction, color: 'var(--wb-accent-text-color)' },
  // meta / frontmatter
  { tag: tags.meta, color: 'var(--wb-accent-text-color)' },
  { tag: tags.documentMeta, color: 'var(--wb-accent-text-color)' },
  { tag: tags.annotation, color: 'var(--wb-accent-text-color)' },
  // code / literals
  { tag: tags.keyword, color: 'var(--wb-syntax-caml-key)' },
  { tag: [tags.atom, tags.bool], color: 'var(--wb-syntax-caml-val)' },
  { tag: [tags.literal, tags.inserted], color: 'var(--wb-syntax-wiki)' },
  { tag: [tags.string, tags.deleted], color: 'var(--wb-syntax-caml-val)' },
  { tag: [tags.regexp, tags.escape], color: 'var(--wb-syntax-caml-val)' },
  { tag: tags.number, color: 'var(--wb-syntax-caml-val)' },
  // names
  { tag: [tags.variableName, tags.definition(tags.variableName)], color: 'var(--wb-text-color)' },
  { tag: [tags.typeName, tags.namespace, tags.className], color: 'var(--wb-syntax-caml-key)' },
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: 'var(--wb-syntax-caml-key)' },
  { tag: tags.labelName, color: 'var(--wb-syntax-wiki)' },
  // url — handled with tags.link above (traditional blue weblinks)
  // punctuation
  { tag: [tags.punctuation, tags.separator, tags.bracket], color: 'var(--wb-accent-text-color)' },
  // invalid
  // wikibonsai zombie
  { tag: zombieTag, color: 'var(--wb-syntax-invalid)' },
  // wibomd extensions — mirror the markdown-it preview
  { tag: highlightTag, backgroundColor: 'var(--wb-syntax-highlight)' },
  // math: purple + monospace, NOT the CAML key/value blue-teal
  { tag: mathTag, color: '#8b5cf6', fontFamily: 'monospace' },
  // task items: normal text (the whole `[x] done` item), off tags.list's CAML value teal
  { tag: taskTag, color: 'var(--wb-text-color)' },
  // callouts — per type, reading the shared --callout-* tokens (rendered-md.css)
  { tag: calloutTags.note, color: 'var(--callout-note)', fontWeight: 'bold' },
  { tag: calloutTags.tip, color: 'var(--callout-tip)', fontWeight: 'bold' },
  { tag: calloutTags.important, color: 'var(--callout-important)', fontWeight: 'bold' },
  { tag: calloutTags.warning, color: 'var(--callout-warning)', fontWeight: 'bold' },
  { tag: calloutTags.caution, color: 'var(--callout-caution)', fontWeight: 'bold' },
  { tag: calloutTags.generic, color: 'var(--wb-syntax-caml-key)', fontWeight: 'bold' },
  // criticmarkup — green additions, red deletions, yellow highlights, dim comments, amber
  // substitutions. Mark alphas RULED 2026-09-19: the preview's 0.22/0.20 are canonical
  // (rendered-md.css holds the rendered-form twin of these values)
  { tag: criticTags.insert, color: '#3fa34d', backgroundColor: 'rgba(87, 171, 90, 0.22)' },
  { tag: criticTags.delete, color: '#d1453b', backgroundColor: 'rgba(229, 83, 75, 0.2)', textDecoration: 'line-through' },
  { tag: criticTags.highlight, backgroundColor: 'rgba(255, 214, 0, 0.35)' },
  { tag: criticTags.comment, color: 'var(--wb-accent-text-color)', fontStyle: 'italic' },
  { tag: criticTags.substitute, color: '#c9770f', backgroundColor: 'rgba(201, 119, 15, 0.14)' },
  // invalid
  { tag: tags.invalid, color: 'var(--wb-syntax-error)' },
]);

/**
 * visible-whitespace markers (highlightWhitespace toggle). VSCode-like: the
 * marker sits just OFF the background — a dim tone nudged slightly toward the
 * text color — plus a touch of transparency. Theme-aware via color-mix (light
 * mixes toward the light bg, dark toward the dark bg). CM's defaults hardcode
 * #aaa (space dot) / #888 (tab arrow), so both backgroundImages are overridden.
 * The default formula (fallback) suits light themes; dark themes override
 * `--wb-whitespace` in app.css with a darker (less text-mixed) tone
 */
const WHITESPACE_COLOR: string =
  'var(--wb-whitespace, color-mix(in srgb, color-mix(in srgb, var(--wb-text-color) 22%, var(--wb-editor-content-bg)) 70%, transparent))';
/** same arrow path as CM's default, recolored via mask (fill takes WHITESPACE_COLOR) */
const WHITESPACE_TAB_SVG: string =
  'url(\'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><path stroke="black" stroke-width="1" fill="none" d="M1 10H196L190 5M190 15L196 10M197 4L197 16"/></svg>\')';

/** editor base theme — layout, gutters, search panel, selections */
export const editorTheme: Extension = EditorView.theme({
  '&': {
    height: '100%',
    // IDE-like density — smaller type + tight line-height fits ~50 lines in a
    // typical pane. Unitless line-height so headings (fontSize: 1.4em etc.) scale.
    fontSize: '12px',
    // re-theme atomic-editor's live-preview accents (blockquote rails, code
    // rails, task checkboxes, reveal tints) from its purple to the WB green
    '--atomic-editor-accent': 'var(--wb-accent)',
    '--atomic-editor-accent-bright': '#57ab5a',
    '--atomic-editor-accent-soft': 'color-mix(in srgb, var(--wb-accent) 72%, white 28%)',
    // ...and its surfaces from hardcoded-dark to the app THEME tokens, so code
    // blocks / table cells flip with light/dark (same tokens the preview uses)
    '--atomic-editor-bg': 'var(--wb-editor-content-bg)',
    '--atomic-editor-bg-surface': 'var(--wb-background-accent-color)',
    '--atomic-editor-bg-panel': 'var(--wb-background-accent-color)',
    // darker-than-bg (not lighter) in BOTH themes: black-mix over the content
    // bg reads as a recessed surface — light theme gets the standard light
    // gray, dark theme goes deeper instead of washing lighter
    '--atomic-editor-code-bg': 'var(--code-bg)',
    '--atomic-editor-border': 'var(--wb-accent-color-light)',
    '--atomic-editor-fg': 'var(--wb-text-color)',
    '--atomic-editor-fg-muted': 'var(--wb-accent-text-color)',
    '--atomic-editor-fg-faint': 'var(--wb-accent-text-color)',
    // traditional blue weblinks — SAME expression as the tags.link/tags.url
    // highlight rule, so the rendered link + its ↗ icon match raw-url syntax
    // (green --wb-syntax-wiki is the WIKIlink color, not the weblink color)
    '--atomic-editor-link': 'var(--wb-syntax-url)',
    '--atomic-editor-link-hover': 'var(--wb-syntax-url)',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'monospace',
    lineHeight: '1.3',
  },
  // live-mode blockquote rail matches the RENDER view's (.rendered-md blockquote) —
  // targeted here so --atomic-editor-accent-soft keeps driving the reveal tint
  '.cm-line.cm-atomic-blockquote': {
    borderLeftColor: 'color-mix(in srgb, var(--wb-accent-text-color) 55%, transparent)',
  },
  '.cm-content': {
    paddingTop: '1rem',
    paddingBottom: '50vh',
    paddingLeft: '0',
    paddingRight: '0',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  '.cm-line': {
    paddingLeft: '8px',
    paddingRight: '8px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--wb-editor-content-bg)',
    color: 'var(--wb-accent-text-color)',
    border: 'none',
    paddingRight: '4px',   /* tighter gap between the line-number gutter and the text */
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--wb-text-color)',
  },
  // fold gutter chevrons — quiet until hovered, like the tree-view carets
  '.cm-foldGutter .cm-gutterElement': {
    cursor: 'pointer',
    color: 'var(--wb-accent-text-color)',
  },
  '.cm-foldGutter .cm-gutterElement:hover': {
    color: 'var(--wb-text-color)',
  },
  // collapsed-range placeholder — re-theme the stock light-gray chip to tokens
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--wb-background-accent-color)',
    border: '1px solid var(--wb-accent-color-light)',
    color: 'var(--wb-accent-text-color)',
    borderRadius: '4px',
    padding: '0 6px',
    margin: '0 2px',
    cursor: 'pointer',
  },
  '&.cm-focused .cm-activeLineGutter': {
    fontWeight: 'bold',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--wb-accent) 25%, transparent) !important',
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--wb-hover-color)',
  },
  // visible whitespace (highlightWhitespace toggle) — just off the bg, a touch transparent
  '.cm-highlightSpace': {
    backgroundImage: `radial-gradient(circle at 50% 55%, ${WHITESPACE_COLOR} 0 22%, transparent 26%)`,
  },
  '.cm-highlightTab': {
    backgroundImage: 'none',
    backgroundColor: WHITESPACE_COLOR,
    maskImage: WHITESPACE_TAB_SVG,
    maskSize: 'auto 100%',
    maskPosition: 'right 90%',
    maskRepeat: 'no-repeat',
    WebkitMaskImage: WHITESPACE_TAB_SVG,
    WebkitMaskSize: 'auto 100%',
    WebkitMaskPosition: 'right 90%',
    WebkitMaskRepeat: 'no-repeat',
  },
  // #tag highlight (cm-tags.ts decoration) — a faint pill, themeable via --wb-syntax-tag(-bg).
  // NO padding: when the mark co-occurs with other decorations CM splits it into
  // adjacent spans, and per-span horizontal padding rendered `#todo` as broken-up
  // per-fragment pills. Backgrounds on padding-less spans abut seamlessly.
  '.cm-hashtag': {
    color: 'var(--wb-syntax-tag)',
    backgroundColor: 'var(--wb-syntax-tag-bg)',
    borderRadius: '3px',
  },
  // search panel
  '.cm-panels': {
    backgroundColor: 'var(--wb-background-accent-color)',
    borderBottom: '1px solid var(--wb-accent-color-light)',
    padding: '4px 8px',
  },
  '.cm-panels .cm-search': {
    display: 'grid',
    gridTemplateColumns: '1fr auto auto auto auto',
    alignItems: 'center',
    gap: '4px',
    padding: '0',
    fontSize: '13px',
  },
  '.cm-panels br': { display: 'none' },
  '.cm-textfield': {
    backgroundColor: 'var(--wb-textbox-color) !important',
    color: 'var(--wb-text-color) !important',
    border: '1px solid var(--wb-accent-color-light) !important',
    borderRadius: '4px',
    padding: '4px 8px',
    fontSize: '13px',
    outline: 'none',
    height: '30px',
    width: '100%',
    boxSizing: 'border-box',
  },
  '.cm-textfield:focus': {
    borderColor: 'var(--wb-hover-color) !important',
  },
  '.cm-search input[name="replace"]': { gridColumn: '1', height: '30px' },
  '.cm-search button[name="replace"]': { gridColumn: '2' },
  '.cm-search button[name="replaceAll"]': { gridColumn: '3' },
  '.cm-panels button': {
    backgroundColor: 'transparent',
    color: 'var(--wb-accent-text-color)',
    border: 'none',
    cursor: 'pointer',
    padding: '3px 8px',
    borderRadius: '4px',
    fontSize: '13px',
    height: '30px',
    whiteSpace: 'nowrap',
  },
  '.cm-panels button:hover': {
    backgroundColor: 'var(--wb-accent-color-light)',
    color: 'var(--wb-text-color)',
  },
  '.cm-panels .cm-button': { backgroundImage: 'none' },
  '.cm-panels button[name="close"]': {
    border: 'none',
    fontSize: '16px',
    padding: '0 4px',
    color: 'var(--wb-accent-text-color)',
  },
  '.cm-search label': { display: 'none !important' },
  '.cm-panels input[type="checkbox"]': { display: 'none' },
  // match highlights
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--wb-accent) 30%, transparent)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--wb-accent) 50%, transparent)' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--wb-accent) 15%, transparent)' },
  // hotter + more opaque than the ==highlight== token ON PURPOSE: a search flash
  // must pop over any content, incl. authored highlights (RULED 2026-09-19: stays)
  '.cm-search-highlight': { backgroundColor: 'rgba(255, 200, 0, 0.4)', borderRadius: '2px' },
  // live-edit widgets (live/constructs): katex math + rendered callout boxes
  // (box styling shared via rendered-md.css — no more hand-sync).
  '.cm-live-math-display': { display: 'block', textAlign: 'center', padding: '4px 0' },
  // caml conceal: keys become fixed-width cells so values column-align
  '.cm-live-caml-key': { display: 'inline-block' },
  // rendered embed — embed-green rail; displays in FULL (no internal scroll)
  '.cm-live-embed': {
    borderLeft: '3px solid var(--wb-link-embed)',
    borderRadius: '4px',
    padding: '0.4em 1em',
    margin: '2px 0 6px',
    backgroundColor: 'color-mix(in srgb, var(--wb-editor-content-bg) 94%, black 6%)',
    fontSize: '0.95em',
  },
  '.cm-live-embed > :first-child': { marginTop: '0' },
  '.cm-live-embed > :last-child': { marginBottom: '0' },
  // wikilinks inside atomic's table widget (patched cell tokens) — the
  // editor's wikilink green + pointer; cmd/ctrl+click follows, hover previews
  '.cm-atomic-wikilink': {
    color: 'var(--wb-syntax-wiki)', // the editor's wikilink green (--wb-view-link = plain text color)
    cursor: 'pointer',
  },
  // hidden frontmatter marker (live/constructs FrontmatterWidget) and folded
  // caml run marker (CamlFoldWidget) — the ⋯ / :: is the ONLY visible trace of
  // the concealed source, so it gets a subtle full-width pill (tinted bar)
  // rather than bare dim text; click/arrow in to edit
  '.cm-live-frontmatter, .cm-live-caml-fold': {
    color: 'var(--wb-accent-text-color)',
    opacity: '0.75',
    textAlign: 'center',
    cursor: 'pointer',
    lineHeight: '1',
    padding: '3px 0',
    userSelect: 'none',
    backgroundColor: 'var(--wb-accent-color-light)',
    borderRadius: '6px',
  },
  '.cm-live-frontmatter:hover, .cm-live-caml-fold:hover': {
    opacity: '1',
  },
  // rendered mermaid diagram (live/constructs MermaidWidget)
  '.cm-live-mermaid': {
    display: 'flex',
    justifyContent: 'center',
    padding: '6px 0',
  },
  '.cm-live-mermaid svg': { maxWidth: '100%' },
  // dimmed source shown until the async SVG patches in (or when it can't)
  '.cm-live-mermaid-source': {
    margin: '0',
    padding: '0.4em 1em',
    fontFamily: 'monospace',
    fontSize: '0.85em',
    opacity: '0.6',
    backgroundColor: 'var(--code-bg)',
    borderRadius: '6px',
  },
  // callout boxes are styled by the shared rendered-md.css block (grouped with
  // the preview); the live widget keeps only its tighter spacing here
  '.cm-live-rendered .markdown-alert': { margin: '0.4em 0' },
  '.cm-live-rendered .markdown-alert > p': { margin: '0.2em 0' },
  '.cm-live-callout': {
    fontWeight: '600',
    fontSize: '0.85em',
    padding: '1px 7px',
    borderRadius: '10px',
    border: '1px solid currentColor',
  },
  '.cm-live-callout-note': { color: 'var(--callout-note)' },
  '.cm-live-callout-tip': { color: 'var(--callout-tip)' },
  '.cm-live-callout-important': { color: 'var(--callout-important)' },
  '.cm-live-callout-warning': { color: 'var(--callout-warning)' },
  '.cm-live-callout-caution': { color: 'var(--callout-caution)' },
  // selection gutter — half-brightened line numbers for selected (non-cursor) lines
  '.cm-gutterElement.cm-selected-line': {
    color: 'var(--wb-text-color)',
    opacity: '0.8',
  },
});

/**
 * a `GutterMarker` that adds .cm-selected-line to gutter elements for
 * lines within a selection (excluding the cursor line)
 */
const selectedLineMarker: GutterMarker = new class extends GutterMarker {
  elementClass = 'cm-selected-line';
};

const selectionGutterField: StateField<RangeSet<GutterMarker>> = StateField.define<RangeSet<GutterMarker>>({
  create(state): RangeSet<GutterMarker> {
    return buildSelectionMarkers(state);
  },
  update(value, tr): RangeSet<GutterMarker> {
    if (tr.selection || tr.docChanged) {
      return buildSelectionMarkers(tr.state);
    }
    return value;
  },
});

function buildSelectionMarkers(state: import('@codemirror/state').EditorState): RangeSet<GutterMarker> {
  const markers: any[] = [];
  const cursorLine: number = state.doc.lineAt(state.selection.main.head).number;

  for (const range of state.selection.ranges) {
    if (range.empty) continue;
    const from: number = state.doc.lineAt(range.from).number;
    const to: number = state.doc.lineAt(range.to).number;
    for (let l: number = from; l <= to; l++) {
      if (l !== cursorLine) {
        const line = state.doc.line(l);
        markers.push(selectedLineMarker.range(line.from));
      }
    }
  }

  markers.sort((a: any, b: any) => a.from - b.from);
  return RangeSet.of(markers);
}

export const selectionLineGutter: Extension = [
  selectionGutterField,
  gutterLineClass.from(selectionGutterField),
];
