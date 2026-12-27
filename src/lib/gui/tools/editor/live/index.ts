/**
 * live-edit mode — the 👁 overlay over the codemirror/ substrate (edit/ = no overlay, preview/ =
 * rendered pane, live/ = conceal-as-you-type).
 *
 * Three layers, one extension bundle:
 *  - atomic-editor's pure-CM6 modules (inline-preview conceal/reveal + table
 *    widgets), deep-imported so the React wrapper never loads — subpath
 *    exports come from patches/@atomic-editor+editor+0.6.2.patch.
 *  - the reveal engine (reveal.ts): the decoration field driving the
 *    constructs/ registry (math, callouts, embeds, caml, critic, mermaid,
 *    wikilinks) under one selection-reveal + pointer-freeze rhythm.
 *  - cursor physics (cursor.ts): doc-coordinate motion, click entry, the
 *    repeat-skid guard.
 *
 * codemirror/CodeMirrorEditor.svelte consumes ONLY liveEditing() and
 * themeChangedEffect; the substrate never imports atomic directly
 */

import type { Extension } from '@codemirror/state';
import { inlinePreview } from '@atomic-editor/editor/inline-preview';
import { tables } from '@atomic-editor/editor/table-widget';
import '@atomic-editor/editor/styles.css'; // load-bearing: no-layout-shift line sizing
import { revealBundle } from './reveal';
import { cursorBundle } from './cursor';
import { widgetLinks } from './widget-links';

export { themeChangedEffect } from './reveal';

export interface LiveEditingOpts {
  /** rendered-link opens route through the host shell, not window.open */
  onLinkClick: (url: string) => void;
  /** the preview's markdown-it render — callout/embed widgets match it 1:1 */
  renderMarkdown?: (mkdn: string) => string;
  /** resolve `![[target#header]]` to the markdown it renders (live/embed-source.ts), null = keep raw */
  embedSource?: (filename: string, header?: string) => string | null;
  /**
   * resolve `[[target]]` to its display title + doctype (live-mode title rendering);
   * null = keep raw text (zombie/void, or label === filename)
   */
  linkLabel?: (target: string) => import('./constructs').WikiTitleInfo | null;
  /** valid file, invalid header — a labelled link's dead fragment materializes after the label */
  isInvalidHeader?: (fname: string, header: string) => boolean;
}

/** the complete live-edit extension set — include only in live mode */
export function liveEditing(opts: LiveEditingOpts): Extension[] {
  return [
    inlinePreview({ onLinkClick: opts.onLinkClick }),
    tables({ onLinkClick: opts.onLinkClick }),
    widgetLinks(opts.onLinkClick),
    // WB layer LAST in the set so the wikibonsai() plugin's decorations
    // (zombie/doctype coloring, type tokens) keep precedence on their spans
    ...revealBundle(opts.renderMarkdown, opts.embedSource, opts.linkLabel, opts.isInvalidHeader),
    ...cursorBundle(),
  ];
}
