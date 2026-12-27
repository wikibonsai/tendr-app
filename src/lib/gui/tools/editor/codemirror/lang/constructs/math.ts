/**
 * `$inline$` / `$$block$$` math — a WikiBonsai-owned @lezer/markdown extension (editor parity
 * with the katex preview). A `$`/`$$` delimiter resolved into a Math node with MathMark on the
 * `$` runs; the span is colored via `mathTag` (themed in cm-theme.ts). To keep bare `$` (prices
 * like `$5`) from forming spurious math, the open/close flags gate on adjacent whitespace, the
 * way emphasis does — imperfect (`$5$` still pairs), but good enough for source highlighting
 */
import { Tag, tags as t } from '@lezer/highlight';
import type { MarkdownConfig, InlineContext, DelimiterType } from '@lezer/markdown';

/** custom math tag — colored in cm-theme.ts */
export const mathTag: Tag = Tag.define();

const MathDelim: DelimiterType = { resolve: 'Math', mark: 'MathMark' };

const SPACE = 32;

export const Math: MarkdownConfig = {
  defineNodes: [
    { name: 'Math', style: { 'Math/...': mathTag } },
    { name: 'MathMark', style: t.processingInstruction },
  ],
  parseInline: [{
    name: 'Math',
    parse(cx: InlineContext, next: number, pos: number): number {
      if (next !== 36 /* $ */) return -1;
      const len: number = cx.char(pos + 1) === 36 ? 2 : 1;   // `$$` block or `$` inline
      const before: number = pos > cx.offset ? cx.char(pos - 1) : SPACE;
      const after: number = cx.char(pos + len);
      const canOpen: boolean = after !== SPACE && after !== -1;   // not `$ ` / `$<eol>`
      const canClose: boolean = before !== SPACE;                 // not ` $`
      return cx.addDelimiter(MathDelim, pos, pos + len, canOpen, canClose);
    },
    after: 'Emphasis',
  }],
};
