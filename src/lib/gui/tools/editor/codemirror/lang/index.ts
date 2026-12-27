/**
 * the WikiBonsai syntax extensions for CodeMirror 6.
 *
 * Combines the lezer-wikirefs + lezer-caml grammars with a caudex-aware
 * decoration ViewPlugin. The per-node decoration KNOWLEDGE (semantic classes,
 * zombie/doctype marks, type tokens) lives in the codemirror-wikirefs /
 * codemirror-caml packages, beside the grammars; this plugin just walks the
 * tree and delegates each node to those primitives. The conceal/reveal half of
 * live mode is a separate field (../live), so this runs reveal-INDEPENDENT in
 * EVERY mode — the semantic classes the editor's click/hover/context-menu
 * handlers detect must exist even when the raw `[[ ]]` shows
 */

import { wikirefs, zombieTag } from '@wikibonsai/lezer-wikirefs';
import type { WikiRefsOpts } from '@wikibonsai/lezer-wikirefs';
import { caml } from '@wikibonsai/lezer-caml';
import type { CamlOpts } from '@wikibonsai/lezer-caml';
import { wikiLinkDecorations, WIKI_NODE_CLASS as WIKIREFS_NODE_CLASS } from '@wikibonsai/codemirror-wikirefs';
import { camlDecorations, CAML_NODE_CLASS } from '@wikibonsai/codemirror-caml';

import { ViewPlugin, Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { StateEffect } from '@codemirror/state';
import type { Extension, Range, StateEffectType } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';

// re-exports

export { wikirefs, caml, zombieTag };
export type { WikiRefsOpts, CamlOpts };

// caudex effect

/** effect to signal that the caudex index changed (zombie state may have changed) */
export const caudexChangedEffect: StateEffectType<null> = StateEffect.define<null>();

// zombie types

export type IsZombieFn = (filename: string) => boolean;
/**
 * header-level zombie: the FILE resolves but `header` (fragment sans `#`) matches none of
 * its indexed headings. Computed from caudex CONTENTS by the wiring, not node state
 */
export type IsInvalidHeaderFn = (filename: string, header: string) => boolean;
/** resolve a wikilink target to its doctype (undefined = none / unresolved) */
export type ResolveDocTypeFn = (filename: string) => string | undefined;

// node classes

/**
 * semantic DOM classes applied to wikiref / caml syntax nodes so the editor's
 * click / hover / context-menu handlers can detect them via `.closest()`. The
 * contract is owned by the packages (import, don't hand-sync) — merged here so
 * the app surface stays one map (wikiref classes + the caml key class)
 */
export const WIKI_NODE_CLASS: Record<string, string> = { ...WIKIREFS_NODE_CLASS, ...CAML_NODE_CLASS };

// decoration plugin

/**
 * a `ViewPlugin` that walks the Lezer syntax tree and delegates each node to the
 * codemirror-wikirefs / codemirror-caml decoration primitives: cursor:pointer
 * + semantic classes + type tokens + zombie/doctype marks. Reveal-independent
 * (no conceal); the conceal/reveal field lives in ../live
 */
function wikiDecorationPlugin(isZombie: IsZombieFn, isInvalidHeader: IsInvalidHeaderFn, resolveDocType: ResolveDocTypeFn): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }

      update(update: ViewUpdate): void {
        const caudexChanged: boolean = update.transactions.some(
          tr => tr.effects.some(e => e.is(caudexChangedEffect)),
        );
        // a build from a partial tree stays broken until the next edit — re-run as
        // the background parse advances
        const treeChanged: boolean = syntaxTree(update.state) !== syntaxTree(update.startState);
        if (update.docChanged || update.viewportChanged || treeChanged || caudexChanged) {
          this.decorations = this.build(update.view);
        }
      }

      build(view: EditorView): DecorationSet {
        const decorations: Range<Decoration>[] = [];
        const push = (deco: Range<Decoration>): void => { decorations.push(deco); };
        // force the parse through the visible ranges (small budget, same move as
        // reveal.ts) — a PARTIAL tree drops a link's Target/Header children and the
        // marks built from it are broken until something else triggers a rebuild
        const firstVisible: number = view.visibleRanges.length ? view.visibleRanges[0].from : 0;
        const lastVisible: number = view.visibleRanges.length
                                  ? view.visibleRanges[view.visibleRanges.length - 1].to
                                  : view.state.doc.length;
        const tree = ensureSyntaxTree(view.state, lastVisible, 20) ?? syntaxTree(view.state);

        // ONE span, gaps included — visibleRanges EXCLUDES concealed regions, and a
        // per-range walk never enters a concealed [[target#header| head (marks on
        // hidden text are harmless). Each primitive is node-name-gated internally.
        tree.iterate({
          from: firstVisible,
          to: lastVisible,
          enter: (node) => {
            // doc-level: the app's 'zombie' docstate IS the wikiref-level 'invalid'
            // (a zombie doc ⇒ invalid wikiref); header-level is invalid either way
            wikiLinkDecorations(view.state, node, push, { isInvalid: isZombie, isInvalidHeader, resolveDocType });
            camlDecorations(view.state, node, push);
          },
        });

        // sort=true: several marks can share a start position (e.g. an embed's
        // cursor + embed-class marks), which a plain from-sort can't order.
        return Decoration.set(decorations, true);
      }
    },
    { decorations: v => v.decorations },
  );
}

// theme

const wikiBonsaiTheme: Extension = EditorView.baseTheme({
  // pointer on plain hover over any wikilink/zombie target (both use -target)
  '.cm-wikilink-target': {
    cursor: 'pointer',
  },
  '.cm-wikilink-cursor': {
    cursor: 'pointer',
  },
  '.cm-wikilink-invalid, .cm-wikilink-invalid *': {
    color: 'var(--wb-syntax-invalid) !important',
  },
});

// public API

/**
 * WikiBonsai syntax extension for CodeMirror 6.
 *
 * Returns the caudex-aware decoration ViewPlugin + base theme. The Lezer
 * markdown extensions (wikirefs, caml) must be passed to
 * markdown({ extensions: [...] }) separately
 */
export function wikibonsai(opts?: { isZombie?: IsZombieFn; isInvalidHeader?: IsInvalidHeaderFn; resolveDocType?: ResolveDocTypeFn }): Extension {
  // always run the decoration plugin: it supplies the semantic classes the
  // editor's click/hover/context-menu handlers rely on, not just zombie styling.
  return [
    wikiDecorationPlugin(
      opts?.isZombie ?? (() => false),
      opts?.isInvalidHeader ?? (() => false),
      opts?.resolveDocType ?? (() => undefined),
    ),
    wikiBonsaiTheme,
  ];
}
