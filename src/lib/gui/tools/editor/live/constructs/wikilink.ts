/**
 * `[[target]]` live rendering — a thin adapter over codemirror-wikirefs's
 * `wikiLinkConceal` primitive, which owns the grammar knowledge (conceal the
 * brackets/pipe, show a resolved plain link's TITLE, materialize a dead
 * `#fragment` after an alias label). This file only wires the package primitive
 * into the unified reveal engine: it gates on the shared reveal rhythm and
 * stamps `liveConstruct: 'wikilink'` on the replace decos so cursor physics
 * (../cursor.ts) can resolve entry into an owned span
 */

import type { SyntaxNodeRef } from '@lezer/common';

import { wikiLinkConceal } from '@wikibonsai/codemirror-wikirefs';
import { NODE } from '@wikibonsai/lezer-wikirefs';

import type { BuildContext, LiveConstruct } from './types';

export const wikilink: LiveConstruct = {
  name: 'wikilink',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== NODE.WikiLink) return undefined;
    // reveal: token-scoped — a selection touching THE LINK's line shows raw
    // syntax (same full-line rhythm as every other construct)
    if (cx.touchesRevealed(node.from, node.to)) return false;

    wikiLinkConceal(cx.state, node, cx.push, {
      isInvalidHeader: cx.isInvalidHeader ?? ((): boolean => false),
      // the app names its display-text resolver linkLabel; the package calls it htmlText
      htmlText: cx.linkLabel ?? undefined,
      // cursor physics finds owned spans via this stamp (no instanceof sniffing)
      replaceSpec: { liveConstruct: 'wikilink' },
    });
    return false;
  },
};
