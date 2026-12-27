/**
 * `> [!note]` callout blockquotes → fully rendered callout boxes via the
 * SAME markdown-it pipeline the preview uses (github-alerts markup: icon +
 * title + rendered body). Stray inline `[!note]` markers outside blockquotes
 * fall back to a small type chip
 */

import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import type { BuildContext, LiveConstruct } from './types';

const CALLOUT_LABEL: Record<string, string> = {
  CalloutNote: 'Note',
  CalloutTip: 'Tip',
  CalloutImportant: 'Important',
  CalloutWarning: 'Warning',
  CalloutCaution: 'Caution',
};

/**
 * `> [!type]` at the head of a blockquote (allowing the up-to-3-space indent
 * markdown gives blockquotes)
 */
const CALLOUT_BQ_RE = /^\s{0,3}>\s*\[![A-Za-z]+\]/;

/**
 * the fully rendered callout box — html comes from the shared markdown-it
 * pipeline (github-alerts), so structure and styling match the preview
 */
class CalloutBlockWidget extends WidgetType {
  constructor(private readonly html: string) {
    super();
  }
  eq(other: CalloutBlockWidget): boolean {
    return other.html === this.html;
  }
  toDOM(): HTMLElement {
    const div: HTMLElement = document.createElement('div');
    div.className = 'cm-live-rendered cm-live-callout-block';
    // note-derived html: sanitized upstream — revealBundle DOMPurifies the host renderer
    div.innerHTML = this.html;
    return div;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

/** fallback chip for a stray inline `[!note]` marker outside a blockquote */
class CalloutChipWidget extends WidgetType {
  constructor(private readonly nodeName: string) {
    super();
  }
  eq(other: CalloutChipWidget): boolean {
    return other.nodeName === this.nodeName;
  }
  toDOM(): HTMLElement {
    const span: HTMLElement = document.createElement('span');
    const type: string = this.nodeName.slice('Callout'.length).toLowerCase();
    span.className = `cm-live-callout cm-live-callout-${type}`;
    span.textContent = CALLOUT_LABEL[this.nodeName];
    return span;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

export const callout: LiveConstruct = {
  name: 'callout',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    // callout blockquote → one rendered block widget over the whole quote
    if (node.name === 'Blockquote') {
      const raw: string = cx.state.sliceDoc(node.from, node.to);
      if (!CALLOUT_BQ_RE.test(raw)) return true; // plain quote: descend (may hold math)
      if (!cx.renderer || cx.touchesRevealed(node.from, node.to)) return false;
      cx.push(Decoration.replace({
        widget: new CalloutBlockWidget(cx.renderer(raw)),
        block: true,
        liveConstruct: 'callout',
      }).range(node.from, node.to));
      return false;
    }
    // stray inline marker (not at a blockquote head — those were consumed above)
    if (node.name in CALLOUT_LABEL) {
      if (cx.revealed.has(cx.state.doc.lineAt(node.from).number)) return false;
      cx.push(Decoration.replace({
        widget: new CalloutChipWidget(node.name),
      }).range(node.from, node.to));
      return false;
    }
    return undefined;
  },
};
