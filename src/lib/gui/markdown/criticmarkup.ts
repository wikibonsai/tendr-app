/**
 * a small markdown-it plugin for CriticMarkup:
 *   {++insertion++}  {--deletion--}  {==highlight==}  {>>comment<<}  {~~old~>new~~}
 *
 * Written in-house rather than pulling markdown-it-criticmarkup (unmaintained @0.0.1, and it
 * drags markdown-it-katex@2 + footnote/ins). It's a single INLINE rule that fires on `{`, so
 * it consumes `{==...==}` as one unit BEFORE markdown-it-mark can eat the inner `==` — the
 * conflict that makes the criticmarkup/highlight pair awkward otherwise. Inner text is emitted
 * escaped (html_inline token → rendered raw, but the payload we build is escaped), so html:false
 * safety holds
 */
import type MarkdownIt from 'markdown-it';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline';

interface CriticPattern {
  open: string;
  close: string;
  wrap: (inner: string) => string;   // inner is already HTML-escaped
}

export default function criticmarkup(md: MarkdownIt): void {
  const esc = (s: string): string => md.utils.escapeHtml(s);
  const simple: CriticPattern[] = [
    { open: '{++', close: '++}', wrap: (i: string) => `<ins class="critic">${i}</ins>` },
    { open: '{--', close: '--}', wrap: (i: string) => `<del class="critic">${i}</del>` },
    { open: '{==', close: '==}', wrap: (i: string) => `<mark class="critic">${i}</mark>` },
    { open: '{>>', close: '<<}', wrap: (i: string) => `<span class="critic comment">${i}</span>` },
  ];

  const rule = (state: StateInline, silent: boolean): boolean => {
    const src: string = state.src;
    const start: number = state.pos;
    if (src.charCodeAt(start) !== 0x7B /* { */) return false;

    // substitution first (its open `{~~` is distinct): {~~old~>new~~}
    if (src.startsWith('{~~', start)) {
      const end: number = src.indexOf('~~}', start + 3);
      if (end === -1) return false;
      const inner: string = src.slice(start + 3, end);
      if (!silent) {
        const arrow: number = inner.indexOf('~>');
        const token = state.push('html_inline', '', 0);
        token.content = arrow === -1
                      ? `<span class="critic">${esc(inner)}</span>`
                      : `<del class="critic">${esc(inner.slice(0, arrow))}</del><ins class="critic">${esc(inner.slice(arrow + 2))}</ins>`;
      }
      state.pos = end + 3;
      return true;
    }

    for (const p of simple) {
      if (!src.startsWith(p.open, start)) continue;
      const end: number = src.indexOf(p.close, start + p.open.length);
      if (end === -1) return false;
      if (!silent) {
        const token = state.push('html_inline', '', 0);
        token.content = p.wrap(esc(src.slice(start + p.open.length, end)));
      }
      state.pos = end + p.close.length;
      return true;
    }
    return false;
  };

  // fire on `{` before emphasis/mark; the rule advances past `==}` so the inner `==` is
  // never a tokenizer position (markdown-it-mark can't claim it).
  md.inline.ruler.before('emphasis', 'criticmarkup', rule);
}
