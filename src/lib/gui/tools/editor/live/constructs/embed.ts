/**
 * `![[embed]]` → rendered target content. The raw source line stays HIDDEN
 * until the cursor enters (arrow/click into the render) — then it shows
 * ABOVE the render for editing, Obsidian-style
 */

import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import { conceal } from './types';
import type { BuildContext, LiveConstruct } from './types';

/** embed render cap — a pathological embed target shouldn't stall the editor */
const MAX_EMBED_CHARS = 20000;

/** rendered embed content — full display, no internal scroll */
class EmbedWidget extends WidgetType {
  constructor(private readonly html: string) {
    super();
  }
  eq(other: EmbedWidget): boolean {
    return other.html === this.html;
  }
  toDOM(): HTMLElement {
    const div: HTMLElement = document.createElement('div');
    div.className = 'cm-live-rendered cm-live-embed';
    // note-derived html: sanitized upstream — revealBundle DOMPurifies the host renderer
    div.innerHTML = this.html;
    return div;
  }
  ignoreEvent(): boolean {
    return false; // clicks route through cursor.ts's widgetClickEntry
  }
}

export const embed: LiveConstruct = {
  name: 'embed',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== 'WikiEmbed') return undefined;
    if (!cx.renderer || !cx.embedSource) return false;
    let target: string | null = null;
    let header: string | undefined;
    for (let child = node.node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'WikiLinkTarget' || child.name === 'WikiLinkTargetZombie') {
        target = cx.state.sliceDoc(child.from, child.to).trim();
      } else if (child.name === 'WikiLinkHeader' && child.to > child.from) {
        header = cx.state.sliceDoc(child.from, child.to);
      }
    }
    if (!target) return false;
    const content: string | null = cx.embedSource(target, header);
    if (content === null) return false; // zombie or missing header → the source stays raw
    const line = cx.state.doc.lineAt(node.from);
    const widget = new EmbedWidget(cx.renderer(content.slice(0, MAX_EMBED_CHARS)));
    if (!cx.revealed.has(line.number)) {
      const onlyEmbed: boolean =
        cx.state.sliceDoc(line.from, line.to).trim() === cx.state.sliceDoc(node.from, node.to).trim();
      if (onlyEmbed) {
        // the line IS the embed → the render replaces it wholesale
        cx.push(Decoration.replace({
          widget,
          block: true,
          liveConstruct: 'embed',
        }).range(line.from, line.to));
        return false;
      }
      // embed inline among text → hide just the ![[..]] span, render below
      cx.push(conceal.range(node.from, node.to));
    }
    cx.push(Decoration.widget({ widget, block: true, side: 1 }).range(line.to));
    return false;
  },
};
