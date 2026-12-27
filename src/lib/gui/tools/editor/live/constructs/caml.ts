/**
 * caml attrs live rendering. Off-cursor, each run of adjacent attrs (ONE
 * CamlAttribute node spans the run, whole lines) folds into a dim `::` marker,
 * the same shape as the frontmatter `⋯`. A selection touching any run line
 * unfolds the run into codemirror-caml's `camlAttributeConceal` view (the
 * `: ` / ` :: ` plumbing concealed, keys column-aligned, touched lines raw),
 * and DESCENDS so the wikilink construct can conceal `[[ref]]` values
 * (WikiLink children of this node)
 */

import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';

import { camlAttributeConceal } from '@wikibonsai/codemirror-caml';
import { NODE } from '@wikibonsai/lezer-caml';

import type { BuildContext, LiveConstruct } from './types';

class CamlFoldWidget extends WidgetType {
  eq(): boolean { return true; }
  toDOM(): HTMLElement {
    const el: HTMLElement = document.createElement('div');
    el.className = 'cm-live-caml-fold';
    el.textContent = '::';
    return el;
  }
  // one marker replaces many source lines: pin the height so CM's off-viewport
  // guess doesn't fight scrolling (same reason as the frontmatter marker)
  get estimatedHeight(): number { return 22; }
  ignoreEvent(): boolean {
    // false = the event belongs to the editor, so cursor.ts's widgetClickEntry runs
    return false;
  }
}

export const caml: LiveConstruct = {
  name: 'caml',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (node.name !== NODE.CamlAttribute) return undefined;
    if (!cx.touchesRevealed(node.from, node.to)) {
      cx.push(Decoration.replace({
        widget: new CamlFoldWidget(),
        block: true,
        liveConstruct: 'caml',
      }).range(node.from, node.to));
      return false;
    }
    camlAttributeConceal(cx.state, cx.revealed, node, cx.push);
    return true;
  },
};
