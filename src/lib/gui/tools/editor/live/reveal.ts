/**
 * the reveal engine — live mode's decoration infrastructure. Knows NOTHING
 * about individual constructs (those live in ./constructs/, one module each);
 * it owns:
 *
 *  - selection-driven reveal: lines the selection touches show raw syntax
 *    (FULL-LINE reveal for every construct — atomic's
 *    native markdown links are patched to the same rhythm; see
 *    patches/@atomic-editor+editor)
 *  - the decoration FIELD: one syntax-tree walk per rebuild, dispatched
 *    through the construct registry. A StateField, NOT a ViewPlugin —
 *    plugin-provided decorations may not replace line breaks (CM6 hard
 *    error), and blocks (callouts, $$ math, fences) span lines. It rebuilds
 *    on a doc change, a selection move, and caudexChangedEffect (the index
 *    moved: link titles, embed sources and zombie state are resolved against
 *    it, so the same signal the wikibonsai() plugin rebuilds on drives this
 *    field too), and on themeChangedEffect (mermaid diagrams carry the theme).
 *  - the mouse-release FREEZE: decorations must not rebuild while the
 *    pointer is down (a mousedown that moves the cursor re-conceals the
 *    departed region, SHIFTING text under the pointer before mouseup reads
 *    it), plus the scroll-pinned thaw.
 *
 * See cursor.ts for the cursor-physics doctrine
 */

import DOMPurify from 'dompurify';
import { PURIFY_CONFIG } from '$lib/gui/markdown/sanitize';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, Facet } from '@codemirror/state';
import type { EditorState, Range, StateEffectType } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { caudexChangedEffect } from '../codemirror/lang';
import { CONSTRUCTS } from './constructs';
import type { BuildContext, WikiTitleInfo } from './constructs';
import { log } from '$lib/system/logger';

/** parse budget for the doc-wide walk (ms) — typical notes finish in ~1ms */
const PARSE_BUDGET_MS = 50;

const rlog = log.scope('reveal');

/**
 * the markdown renderer the callout/embed widgets use — the host provides
 * the preview's markdown-it instance so live rendering matches the preview
 */
export const liveMarkdownRenderer = Facet.define<(mkdn: string) => string, ((mkdn: string) => string) | null>({
  combine: (values) => values[0] ?? null,
});

/**
 * embed source lookup — the host resolves `![[target#header]]` to the target's
 * markdown or that header's section (caudex fileContents, synchronous);
 * null = zombie or missing header → no widget
 */
export const liveEmbedSource = Facet.define<(filename: string, header?: string) => string | null, ((filename: string, header?: string) => string | null) | null>({
  combine: (values) => values[0] ?? null,
});

/**
 * wikilink title lookup — the host resolves a `[[target]]` to its display label + doctype
 * (via resolveHtmlText + describeRef); null = keep raw (zombie/void, or label === filename)
 */
export const liveLinkLabel = Facet.define<(target: string) => WikiTitleInfo | null, ((target: string) => WikiTitleInfo | null) | null>({
  combine: (values) => values[0] ?? null,
});

/** valid file, invalid header — drives the labelled link's dead-fragment widget */
export const liveInvalidHeader = Facet.define<(fname: string, header: string) => boolean, ((fname: string, header: string) => boolean) | null>({
  combine: (values) => values[0] ?? null,
});

/**
 * 1-based line numbers any selection range touches — those lines show raw
 * syntax (ONE reveal rhythm across every construct)
 */
export function revealedLines(state: EditorState): Set<number> {
  const lines: Set<number> = new Set();
  for (const range of state.selection.ranges) {
    const from: number = state.doc.lineAt(range.from).number;
    const to: number = state.doc.lineAt(range.to).number;
    for (let n = from; n <= to; n++) lines.add(n);
  }
  return lines;
}

function build(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const revealed: Set<number> = revealedLines(state);
  const cx: BuildContext = {
    state,
    revealed,
    renderer: state.facet(liveMarkdownRenderer),
    embedSource: state.facet(liveEmbedSource),
    linkLabel: state.facet(liveLinkLabel),
    isInvalidHeader: state.facet(liveInvalidHeader),
    push: (deco: Range<Decoration>): void => { decorations.push(deco); },
    // line-rounded: a selection anywhere on a construct's line(s) reveals it
    // (RULED 2026-08-31 — full-line reveal, one rhythm everywhere; atomic's
    // token-scoped Link rule is patched to match)
    touchesRevealed: (from: number, to: number): boolean => {
      const start: number = state.doc.lineAt(from).number;
      const end: number = state.doc.lineAt(to).number;
      for (let n = start; n <= end; n++) if (revealed.has(n)) return true;
      return false;
    },
  };

  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state);
  tree.iterate({
    enter: (node) => {
      for (const construct of CONSTRUCTS) {
        const claimed: boolean | undefined = construct.enter(cx, node);
        if (claimed === false) return false; // mine, skip children
        if (claimed === true) return;        // mine, descend
      }
      return; // unclaimed → descend
    },
  });

  return Decoration.set(decorations, true);
}

/** the page theme changed: widgets drawn in the theme's colors (mermaid diagrams) rebuild */
export const themeChangedEffect: StateEffectType<null> = StateEffect.define<null>();

/** ── mouse-release freeze ── */
const refreshDecos = StateEffect.define<null>();
let pointerHeld: boolean = false;

/**
 * exported for the poke-suite — decoration assertions run against the field
 * directly, no EditorView needed
 */
export const revealField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  // rebuild whenever the selection ACTUALLY moved — not just when a spec
  // carried an explicit `selection` (tr.selection misses filter-combined /
  // mapped selection changes, which left the cursor invisibly parked inside
  // a hidden span with the widget still rendered: the "can't edit math" bug).
  // An index change rebuilds too: a link's title widget and an embed's source
  // are resolved against the index, so a rename or a title edit elsewhere
  // re-renders here without a doc change. While the pointer is held, rebuilds
  // FREEZE (see pointerFreeze) so the text can't shift under the mouse between
  // mousedown and mouseup; the thaw rebuild picks up whatever the index did.
  update: (deco, tr) => {
    const thaw: boolean = tr.effects.some((e) => e.is(refreshDecos));
    if (pointerHeld && !thaw) {
      return tr.docChanged ? deco.map(tr.changes) : deco;
    }
    const indexChanged: boolean = tr.effects.some((e) => e.is(caudexChangedEffect));
    const themeChanged: boolean = tr.effects.some((e) => e.is(themeChangedEffect));
    return tr.docChanged || thaw || indexChanged || themeChanged || !tr.newSelection.eq(tr.startState.selection)
         ? build(tr.state)
         : deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const pointerFreeze = ViewPlugin.fromClass(
  class {
    private readonly onDown: () => void;
    private readonly onUp: () => void;
    constructor(view: EditorView) {
      this.onDown = (): void => { pointerHeld = true; };
      this.onUp = (): void => {
        if (!pointerHeld) return;
        pointerHeld = false;
        // scroll-pin the thaw: the rebuild collapses/reveals blocks, which can
        // shift the clicked content wildly ("click the warning box, cursor
        // lands above it"). Pin the CURSOR's screen Y across the rebuild.
        const head: number = view.state.selection.main.head;
        let beforeTop: number | null = null;
        try {
          beforeTop = view.coordsAtPos(head)?.top ?? null;
        } catch (e: unknown) {
          rlog.debug('cursor not measurable before thaw (view unmeasured):', e);
        }
        view.dispatch({ effects: refreshDecos.of(null) });
        if (beforeTop !== null) {
          const anchor: number = beforeTop;
          requestAnimationFrame(() => {
            try {
              const afterTop: number | undefined = view.coordsAtPos(head)?.top;
              if (afterTop != null) view.scrollDOM.scrollTop += afterTop - anchor;
            } catch (e: unknown) {
              rlog.debug('scroll pin skipped after thaw (view gone):', e);
            }
          });
        }
      };
      view.dom.addEventListener('mousedown', this.onDown);
      // window, not view.dom: releases OUTSIDE the editor must still thaw
      window.addEventListener('mouseup', this.onUp);
    }
    destroy(): void {
      window.removeEventListener('mouseup', this.onUp);
    }
  },
);

/** the reveal-engine extension set: facets + field + freeze */
export function revealBundle(
  renderMkdn?: (mkdn: string) => string,
  embedSource?: (filename: string, header?: string) => string | null,
  linkLabel?: (target: string) => WikiTitleInfo | null,
  isInvalidHeader?: (fname: string, header: string) => boolean,
) {
  return [
    // sanitize HERE, not per-widget: the callout/embed widgets innerHTML this
    // renderer's output verbatim, and the host (Editor.svelte) hands us a raw
    // markdown-it render — wrapping the facet value covers every consumer.
    ...(renderMkdn ? [liveMarkdownRenderer.of((mkdn: string): string => DOMPurify.sanitize(renderMkdn(mkdn), PURIFY_CONFIG))] : []),
    ...(embedSource ? [liveEmbedSource.of(embedSource)] : []),
    ...(linkLabel ? [liveLinkLabel.of(linkLabel)] : []),
    ...(isInvalidHeader ? [liveInvalidHeader.of(isInvalidHeader)] : []),
    revealField,
    pointerFreeze,
  ];
}
