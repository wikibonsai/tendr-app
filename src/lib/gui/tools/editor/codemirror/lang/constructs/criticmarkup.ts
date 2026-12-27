/**
 * the CriticMarkup syntax — `{++ins++}` `{--del--}` `{==hl==}` `{>>comment<<}` `{~~old~>new~~}` — a
 * WikiBonsai-owned @lezer/markdown extension, symmetric with the in-house markdown-it plugin.
 * Each form emits its OWN node so the editor colors them by meaning (matching the preview):
 * insertion=green, deletion=red, highlight=yellow, comment=dim, substitution=amber. Fires at `{`
 * before Emphasis, so {==...==} is consumed whole and Highlight never claims the inner ==.
 * Colors live in cm-theme.ts
 */
import { Tag } from '@lezer/highlight';
import type { MarkdownConfig, InlineContext } from '@lezer/markdown';

/** per-form tags — themed in cm-theme.ts */
export const criticTags = {
  insert: Tag.define(),
  delete: Tag.define(),
  highlight: Tag.define(),
  comment: Tag.define(),
  substitute: Tag.define(),
};

const BRACE = 123;   // {

/** 3-char open -> { 3-char close, per-form node } */
const FORMS: Record<string, { close: string; node: string }> = {
  '{++': { close: '++}', node: 'CriticInsert' },
  '{--': { close: '--}', node: 'CriticDelete' },
  '{==': { close: '==}', node: 'CriticHighlight' },
  '{>>': { close: '<<}', node: 'CriticComment' },
  '{~~': { close: '~~}', node: 'CriticSubstitute' },
};

export const CriticMarkup: MarkdownConfig = {
  defineNodes: [
    { name: 'CriticInsert', style: criticTags.insert },
    { name: 'CriticDelete', style: criticTags.delete },
    { name: 'CriticHighlight', style: criticTags.highlight },
    { name: 'CriticComment', style: criticTags.comment },
    { name: 'CriticSubstitute', style: criticTags.substitute },
  ],
  parseInline: [{
    name: 'CriticMarkup',
    parse(cx: InlineContext, next: number, pos: number): number {
      if (next !== BRACE) return -1;
      const open: string = String.fromCharCode(cx.char(pos), cx.char(pos + 1), cx.char(pos + 2));
      const form = FORMS[open];
      if (!form) return -1;
      const c0: number = form.close.charCodeAt(0), c1: number = form.close.charCodeAt(1), c2: number = form.close.charCodeAt(2);
      for (let end: number = pos + 3; end <= cx.end - 3; end++) {
        if (cx.char(end) === c0 && cx.char(end + 1) === c1 && cx.char(end + 2) === c2) {
          return cx.addElement(cx.elt(form.node, pos, end + 3));
        }
      }
      return -1;
    },
    before: 'Emphasis',
  }],
};
