/**
 * callout markers `[!NOTE]` (as in `> [!NOTE]`) — a WikiBonsai-owned @lezer/markdown extension
 * (editor parity with the markdown-it-github-alerts preview). The callout BODY is a normal
 * blockquote (already styled); this recognizes + colors the `[!TYPE]` label, PER TYPE, matching
 * the preview's alert colors (note=blue, tip=green, important=purple, warning=amber, caution=red).
 * A recognized type emits its own node (Callout<Type>); anything else falls to a generic
 * CalloutMark. Matched inline before the Link parser so it wins on `[`. Colors live in cm-theme.ts
 */
import { Tag } from '@lezer/highlight';
import type { MarkdownConfig, InlineContext } from '@lezer/markdown';

/** per-type tags — themed in cm-theme.ts to the preview's alert colors */
export const calloutTags = {
  note: Tag.define(),
  tip: Tag.define(),
  important: Tag.define(),
  warning: Tag.define(),
  caution: Tag.define(),
  generic: Tag.define(),
};

const BRACKET_OPEN = 91;   // [
const BANG = 33;           // !
const BRACKET_CLOSE = 93;  // ]

/** lowercased type -> node name (only the five known types get their own color) */
const TYPE_NODE: Record<string, string> = {
  note: 'CalloutNote',
  tip: 'CalloutTip',
  important: 'CalloutImportant',
  warning: 'CalloutWarning',
  caution: 'CalloutCaution',
};

function isAlpha(ch: number): boolean {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122);
}

export const Callout: MarkdownConfig = {
  defineNodes: [
    { name: 'CalloutNote', style: calloutTags.note },
    { name: 'CalloutTip', style: calloutTags.tip },
    { name: 'CalloutImportant', style: calloutTags.important },
    { name: 'CalloutWarning', style: calloutTags.warning },
    { name: 'CalloutCaution', style: calloutTags.caution },
    { name: 'CalloutMark', style: calloutTags.generic },
  ],
  parseInline: [{
    name: 'CalloutMark',
    parse(cx: InlineContext, next: number, pos: number): number {
      if (next !== BRACKET_OPEN || cx.char(pos + 1) !== BANG) return -1;
      let end: number = pos + 2;
      let type: string = '';
      while (end < cx.end && isAlpha(cx.char(end))) { type += String.fromCharCode(cx.char(end)); end++; }
      if (type.length === 0 || cx.char(end) !== BRACKET_CLOSE) return -1;   // need `[!WORD]`
      const node: string = TYPE_NODE[type.toLowerCase()] || 'CalloutMark';
      return cx.addElement(cx.elt(node, pos, end + 1));
    },
    before: 'Link',
  }],
};
