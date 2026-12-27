/**
 * `==highlight==` — a WikiBonsai-owned @lezer/markdown extension (editor parity with the
 * markdown-it-mark preview). A near-copy of @lezer/markdown's built-in Strikethrough: a
 * symmetric two-char delimiter, resolved into a Highlight node with a HighlightMark on the
 * `==` runs. Highlighting colors come from `highlightTag` (themed in cm-theme.ts)
 */
import { Tag, tags as t } from '@lezer/highlight';
import type { MarkdownConfig, InlineContext, DelimiterType } from '@lezer/markdown';

/** custom highlight tag — colored in cm-theme.ts to mirror the preview's <mark> */
export const highlightTag: Tag = Tag.define();

const HighlightDelim: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' };

export const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': highlightTag } },
    { name: 'HighlightMark', style: t.processingInstruction },
  ],
  parseInline: [{
    name: 'Highlight',
    parse(cx: InlineContext, next: number, pos: number): number {
      // `==` opens/closes; a third `=` bails (mirrors Strikethrough's `~~~` guard).
      if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
      return cx.addDelimiter(HighlightDelim, pos, pos + 2, true, true);
    },
    after: 'Emphasis',
  }],
};
