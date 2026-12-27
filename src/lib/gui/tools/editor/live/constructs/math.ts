/**
 * `$inline$` / `$$block$$` math (Math nodes, lang/constructs/math.ts) → KaTeX
 * widgets. Entry lands IN THE TEX BODY (past the delimiters — "from the $
 * into the body"): single-line math right after the `$`/`$$`, multi-line
 * math on the first/last tex line
 */

import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Decoration, WidgetType } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNodeRef } from '@lezer/common';
import type { BuildContext, LiveConstruct } from './types';

/**
 * stray-`$` guard: inline delimiters can pair across a whole paragraph
 * (`$5 … $10` etc.) — never widget-ize a span this large
 */
const MAX_MATH_SPAN = 500;

class MathWidget extends WidgetType {
  constructor(private readonly tex: string, private readonly display: boolean) {
    super();
  }
  eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.display === this.display;
  }
  toDOM(): HTMLElement {
    const span: HTMLElement = document.createElement('span');
    span.className = 'cm-live-math' + (this.display ? ' cm-live-math-display' : '');
    try {
      katex.render(this.tex, span, { throwOnError: false, displayMode: this.display });
    } catch {
      span.textContent = this.tex; // katex hard-failure → show the raw tex, never a blank
    }
    return span;
  }
  ignoreEvent(): boolean {
    return false; // clicks route through cursor.ts's widgetClickEntry
  }
}

export const math: LiveConstruct = {
  name: 'math',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== 'Math') return undefined;
    const raw: string = cx.state.sliceDoc(node.from, node.to);
    // stray-$ pairing guards: paragraph-spanning "math" stays raw
    if (raw.length > MAX_MATH_SPAN) return false;
    const display: boolean = raw.startsWith('$$') && raw.endsWith('$$');
    if (raw.includes('\n') && !display) return false;
    if (cx.touchesRevealed(node.from, node.to)) return false;
    const tex: string = raw.replace(/^\$+/, '').replace(/\$+$/, '');
    if (tex.trim().length > 0) {
      cx.push(Decoration.replace({
        widget: new MathWidget(tex, display),
        liveConstruct: 'math',
      }).range(node.from, node.to));
    }
    return false;
  },

  entryPos(state: EditorState, from: number, to: number, forward: boolean): number {
    const raw: string = state.sliceDoc(from, to);
    const delim: number = raw.startsWith('$$') ? 2 : 1;
    const startLine = state.doc.lineAt(from);
    const endLine = state.doc.lineAt(to);
    if (startLine.number === endLine.number) {
      return forward ? from + delim : to - delim;
    }
    return forward
         ? state.doc.line(startLine.number + 1).from   // first tex line
         : state.doc.line(endLine.number - 1).to;      // last tex line end
  },
};
