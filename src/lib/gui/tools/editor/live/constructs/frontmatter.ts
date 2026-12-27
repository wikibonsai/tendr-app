/**
 * YAML frontmatter → hidden off-cursor, a dim `⋯` marker holding the line; raw
 * yaml-highlighted source when the cursor is inside (the composite
 * yamlFrontmatter language mounts real yaml under FrontmatterContent).
 *
 * Matches the OUTER grammar's Frontmatter node (codemirror/lang wraps the
 * markdown language in yamlFrontmatter — mounted markdown lives under Body,
 * so a markdown-level frontmatter extension never fires in .md docs).
 *
 * Guards:
 * - node.to includes the closing fence's TRAILING NEWLINE — the block
 *   replace must end at the fence line's end or CM rejects the range.
 * - UNCLOSED frontmatter (no second DashLine) spans the WHOLE DOC while the
 *   user is still typing the fences — concealing would hide everything, so
 *   it stays raw until closed
 */

import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef, SyntaxNode } from '@lezer/common';
import type { BuildContext, LiveConstruct } from './types';

class FrontmatterWidget extends WidgetType {
  eq(): boolean { return true; }
  toDOM(): HTMLElement {
    const el: HTMLElement = document.createElement('div');
    el.className = 'cm-live-frontmatter';
    el.textContent = '⋯';
    return el;
  }
  // one small marker replaces MANY source lines — without an estimate, CM's
  // height guess for the off-viewport block is way off, and the scrollTop
  // corrections on re-measure fight wheel-scrolling toward the doc top
  get estimatedHeight(): number { return 22; }
  ignoreEvent(): boolean {
    // false = the event BELONGS to the editor, so cursor.ts's widgetClickEntry
    // runs (true would make CM skip its handlers and the click dies silently)
    return false;
  }
}

export const frontmatter: LiveConstruct = {
  name: 'frontmatter',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== 'Frontmatter') return undefined;
    // closing fence required: the LAST child must be a DashLine beyond the opener
    let closing: SyntaxNode | null = null;
    for (let child = node.node.firstChild; child; child = child.nextSibling) {
      closing = child.name === 'DashLine' && child.from > node.from ? child : closing;
    }
    if (!closing) return false; // unclosed — raw, and nothing inside is ours
    const to: number = cx.state.doc.lineAt(closing.from).to; // fence line END
    if (cx.touchesRevealed(node.from, to)) return false;
    cx.push(Decoration.replace({
      widget: new FrontmatterWidget(),
      block: true,
      liveConstruct: 'frontmatter',
    }).range(node.from, to));
    return false;
  },
};
