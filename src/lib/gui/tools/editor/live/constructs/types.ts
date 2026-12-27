/**
 * the live-construct interface — one module per rendered construct
 * (math, callout, embed, mermaid, caml, critic, wikilink), each a tuple of
 * (node matcher, decoration rule, optional entry-position rule).
 *
 * The reveal engine (../reveal.ts) walks the syntax tree ONCE and dispatches
 * every node through the registry; cursor physics (../cursor.ts) resolves
 * where entry into an owned span lands via the `liveConstruct` name each
 * construct stamps on its decoration specs — no instanceof sniffing
 */

import { Decoration } from '@codemirror/view';
import type { EditorState, Range } from '@codemirror/state';
import type { SyntaxNodeRef } from '@lezer/common';

/**
 * live-mode wikilink title substitution: a target's display label + its resolved doctype (for
 * the color class); the host answers null to keep the raw text (zombie/void, label == filename)
 */
export interface WikiTitleInfo {
  label: string;
  doctype: string;
}

export interface BuildContext {
  state: EditorState;
  /** 1-based line numbers the selection touches — those lines show raw syntax */
  revealed: Set<number>;
  /** the preview's markdown-it render (callout/embed widgets match it 1:1) */
  renderer: ((mkdn: string) => string) | null;
  /** resolve `![[target#header]]` to its markdown (null = zombie or missing header) */
  embedSource: ((filename: string, header?: string) => string | null) | null;
  /**
   * resolve a `[[target]]` to its display title + doctype for live-mode title rendering
   * (null = keep the raw target text; see WikiTitleInfo)
   */
  linkLabel: ((target: string) => WikiTitleInfo | null) | null;
  /** valid file, invalid header — a labelled link's dead fragment materializes after the label */
  isInvalidHeader: ((fname: string, header: string) => boolean) | null;
  push(deco: Range<Decoration>): void;
  touchesRevealed(from: number, to: number): boolean;
}

export interface LiveConstruct {
  /**
   * registry key — stamp it on decoration specs as `liveConstruct` when the
   * construct defines entryPos, so cursor physics can find it
   */
  name: string;
  /**
   * handle a syntax node.
   *   undefined → not mine, try the next construct
   *   false     → mine, skip the node's children
   *   true      → mine, but DESCEND into children (e.g. a plain blockquote
   *               that may hold math)
   */
  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined;
  /**
   * where cursor entry into an owned span lands (vertical stop / clamp);
   * omitted → the default goal-column landing on the span's near line
   */
  entryPos?(state: EditorState, from: number, to: number, forward: boolean, head: number): number;
}

/** shared empty replace — THE conceal decoration */
export const conceal: Decoration = Decoration.replace({});
