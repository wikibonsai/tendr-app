/**
 * ```mermaid fences → rendered diagrams (block widget, callout-style reveal).
 * Rides the SHARED gui/markdown/mermaid.ts pipeline (one lazy import + theme
 * + svg cache with the preview pane). A widget is keyed on its source and the
 * page's mermaid theme, so a theme switch (themeChangedEffect) redraws it.
 * Other fences stay atomic's business
 */

import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import { pageMermaidTheme, renderMermaidSvg } from '$lib/gui/markdown/mermaid';
import type { MermaidTheme } from '$lib/gui/markdown/mermaid';
import type { BuildContext, LiveConstruct } from './types';

/**
 * toDOM must return synchronously, so the container shows the dimmed source
 * and the async SVG patches in when ready; render failure / absent dep just
 * leaves the source visible
 */
class MermaidWidget extends WidgetType {
  constructor(private readonly source: string, private readonly theme: MermaidTheme) {
    super();
  }
  eq(other: MermaidWidget): boolean {
    return (other.source === this.source) && (other.theme === this.theme);
  }
  toDOM(): HTMLElement {
    const div: HTMLElement = document.createElement('div');
    div.className = 'cm-live-mermaid';
    const pre: HTMLElement = document.createElement('pre');
    pre.className = 'cm-live-mermaid-source';
    pre.textContent = this.source;
    div.appendChild(pre);
    void renderMermaidSvg(this.source).then((svg: string | null) => {
      if (svg !== null) div.innerHTML = svg; // cache hit resolves same-tick-ish → no flash
    });
    return div;
  }
  ignoreEvent(): boolean {
    return false; // clicks route through cursor.ts's widgetClickEntry
  }
}

export const mermaid: LiveConstruct = {
  name: 'mermaid',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== 'FencedCode') return undefined;
    let info: string = '';
    let srcFrom: number = -1;
    let srcTo: number = -1;
    for (let child = node.node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'CodeInfo') info = cx.state.sliceDoc(child.from, child.to).trim();
      if (child.name === 'CodeText') { srcFrom = child.from; srcTo = child.to; }
    }
    if (info.toLowerCase() !== 'mermaid' || srcFrom < 0) return false;
    if (cx.touchesRevealed(node.from, node.to)) return false;
    cx.push(Decoration.replace({
      widget: new MermaidWidget(cx.state.sliceDoc(srcFrom, srcTo), pageMermaidTheme()),
      block: true,
      liveConstruct: 'mermaid',
    }).range(node.from, node.to));
    return false;
  },
};
