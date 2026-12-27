/**
 * header-link gutter — a left-margin marker (next to the fold carets) on any
 * heading that has wikilinks / embeds pointing at it (`[[file#thisHeader]]`).
 * CLICK the glyph to rename the header (same refactor as right-clicking it, which
 * ripples the refs); HOVERING it highlights the heading line so it's clear which
 * one the links point at.
 *
 * Pure helpers (unit-tested) + a thin ViewPlugin/gutter wrapper:
 *   - referencedHeaderSlugs: the set of header slugs this doc is referenced BY.
 *   - referencedHeadingLines: which heading LINES (0-indexed) carry a marker.
 *   - referencedHeadingAt: the heading TEXT at a line, if it's referenced.
 * The set is read live from caudex and rebuilt on caudexChangedEffect (link
 * add/remove) + docChanged (headings edited), mirroring the wiki decoration plugin
 */
import { gutter, GutterMarker, ViewPlugin, EditorView, Decoration } from '@codemirror/view';
import type { ViewUpdate, DecorationSet } from '@codemirror/view';
import type { Extension, StateEffectType } from '@codemirror/state';
import { RangeSet, RangeSetBuilder, StateField, StateEffect } from '@codemirror/state';
import { twine } from '@wikibonsai/synth-core';

import { headingAtLine } from '$lib/gui/state/editor-jump';
import { caudexChangedEffect } from './lang';

/**
 * the set of header slugs the doc at `nodeId` is referenced BY — i.e. every
 * `#header` fragment on an inbound link/embed, slugified so `#my-header` and
 * `## My Header` collapse to one key. caudex's backlinks/backembeds already
 * return each inbound edge with its `header`, so this reads them directly
 */
export function referencedHeaderSlugs(cdx: any, nodeId: string): Set<string> {
  const slugs: Set<string> = new Set<string>();
  for (const field of ['links', 'embeds'] as const) {
    const back: any[] = (field === 'links' ? cdx.backlinks(nodeId) : cdx.backembeds(nodeId)) ?? [];
    for (const edge of back) {
      if (edge?.header) slugs.add(twine.slugify(edge.header));
    }
  }
  return slugs;
}

/**
 * the 0-indexed heading LINES of `docText` whose slug is in `slugs` (fence /
 * setext aware via twine.getHeaders). Ascending, as the gutter builder needs
 */
export function referencedHeadingLines(docText: string, slugs: Set<string>): number[] {
  if (slugs.size === 0) return [];
  const lines: number[] = [];
  for (const h of twine.getHeaders(docText)) {
    if (slugs.has(twine.slugify(h.text))) lines.push(h.line);
  }
  return lines;
}

/**
 * the heading TEXT at 0-indexed `line0` when it is a referenced heading, else
 * null — the click/hover target resolver for the gutter
 */
export function referencedHeadingAt(docText: string, line0: number, slugs: Set<string>): string | null {
  if (slugs.size === 0) return null;
  const hit: twine.HeaderMatch | null = headingAtLine(docText, line0);
  return hit && slugs.has(twine.slugify(hit.text)) ? hit.text : null;
}

/** the context view's link glyph: a plain chain link (stroke = currentColor) */
const LINKED_SVG: string =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
+ '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>'
+ '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'
+ '</svg>';

const MARKER_TITLE: string = 'Click to rename this header and update the links pointing to it';

class HeaderLinkMarker extends GutterMarker {
  toDOM(): Node {
    const el: HTMLSpanElement = document.createElement('span');
    el.className = 'cm-header-link-icon';
    el.innerHTML = LINKED_SVG;
    el.title = MARKER_TITLE;
    return el;
  }
}
const headerLinkMarker: HeaderLinkMarker = new HeaderLinkMarker();

/**
 * hover state: the 0-indexed heading line the gutter glyph is hovered on (or null).
 * Drives a line-highlight decoration so hovering the glyph lights up the heading
 */
const setHoverLine: StateEffectType<number | null> = StateEffect.define<number | null>();
const hoverLineField: StateField<number | null> = StateField.define<number | null>({
  create: (): number | null => null,
  update(val: number | null, tr): number | null {
    for (const e of tr.effects) if (e.is(setHoverLine)) val = e.value;
    return val;
  },
});
const headerHighlightDeco = Decoration.line({ class: 'cm-header-link-hl' });
const hoverHighlight: Extension = EditorView.decorations.compute([hoverLineField], (state): DecorationSet => {
  const line0: number | null = state.field(hoverLineField);
  if (line0 === null || line0 < 0 || line0 >= state.doc.lines) return Decoration.none;
  return Decoration.set([headerHighlightDeco.range(state.doc.line(line0 + 1).from)]);
});

/**
 * gutter that marks referenced headings. `getReferencedSlugs` is a live thunk
 * (closes over caudex + the doc's node) so the markers follow link changes;
 * `onActivate(headerText, event)` fires when the glyph is clicked (the host turns
 * it into the Rename Header refactor). Returns an empty set when caudex isn't
 * ready or the doc isn't indexed
 */
export function headerLinkGutter(
  getReferencedSlugs: () => Set<string>,
  onActivate: (headerText: string, event: MouseEvent) => void,
): Extension[] {
  const plugin = ViewPlugin.fromClass(
    class {
      markers: RangeSet<GutterMarker>;
      constructor(view: EditorView) { this.markers = this.build(view); }
      update(u: ViewUpdate): void {
        if (u.docChanged
          || u.transactions.some(tr => tr.effects.some(e => e.is(caudexChangedEffect as unknown as StateEffectType<unknown>)))) {
          this.markers = this.build(u.view);
        }
      }
      build(view: EditorView): RangeSet<GutterMarker> {
        const lines: number[] = referencedHeadingLines(view.state.doc.toString(), getReferencedSlugs());
        if (lines.length === 0) return RangeSet.empty;
        const builder: RangeSetBuilder<GutterMarker> = new RangeSetBuilder<GutterMarker>();
        for (const line of lines) {
          const from: number = view.state.doc.line(line + 1).from;  // getHeaders line is 0-indexed
          builder.add(from, from, headerLinkMarker);
        }
        return builder.finish();
      }
    },
  );
  // the heading text at a gutter line, if it carries a marker (click/hover target)
  const headingAt = (view: EditorView, from: number): { line0: number; text: string } | null => {
    const line0: number = view.state.doc.lineAt(from).number - 1;
    const text: string | null = referencedHeadingAt(view.state.doc.toString(), line0, getReferencedSlugs());
    return text ? { line0, text } : null;
  };
  return [
    plugin,
    hoverLineField,
    hoverHighlight,
    gutter({
      class: 'cm-header-link-gutter',
      markers: (view) => view.plugin(plugin)?.markers ?? RangeSet.empty,
      domEventHandlers: {
        // on CLICK (not mousedown): the menu opens after mouseup, so the same
        // gesture's click doesn't trip the menu's outside-click dismiss
        click: (view: EditorView, line, event: Event): boolean => {
          const hit = headingAt(view, line.from);
          if (!hit) return false;
          onActivate(hit.text, event as MouseEvent);
          return true;
        },
        mouseover: (view: EditorView, line): boolean => {
          const hit = headingAt(view, line.from);
          const next: number | null = hit ? hit.line0 : null;
          if (view.state.field(hoverLineField) !== next) view.dispatch({ effects: setHoverLine.of(next) });
          return false;
        },
        mouseout: (view: EditorView): boolean => {
          if (view.state.field(hoverLineField) !== null) view.dispatch({ effects: setHoverLine.of(null) });
          return false;
        },
      },
    }),
    EditorView.baseTheme({
      '.cm-header-link-gutter': { width: '18px' },
      '.cm-header-link-icon': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        color: 'var(--wb-text-color)',
        opacity: '0.55',   // a gutter hint, not shouting — but theme-visible
        cursor: 'pointer',
      },
      '.cm-header-link-icon:hover': { opacity: '0.9' },
      // block removes the inline-baseline gap; fixed size fits the gutter; the 1px
      // nudge settles it onto the heading text's optical center (it read a touch high)
      '.cm-header-link-icon svg': { display: 'block', width: '14px', height: '14px', transform: 'translateY(1px)' },
      // hovering the glyph lights up the heading line it points at
      '.cm-header-link-hl': { backgroundColor: 'var(--wb-hover-bg)' },
    }),
  ];
}
