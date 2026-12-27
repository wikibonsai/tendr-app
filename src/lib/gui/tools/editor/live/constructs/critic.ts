/**
 * the CriticMarkup → render view off-line: the 3-char delimiters ({++ ++} {-- --}
 * {== ==} {>> <<} {~~ ~~}) conceal while the content keeps its critic syntax
 * colors; the cursor line shows the raw markers for editing
 */

import type { SyntaxNodeRef } from '@lezer/common';
import { conceal } from './types';
import type { BuildContext, LiveConstruct } from './types';

/**
 * node names from codemirror/lang/constructs/criticmarkup.ts — all delimited by
 * exactly 3 chars each side
 */
const CRITIC_NODES: Set<string> = new Set([
  'CriticInsert', 'CriticDelete', 'CriticHighlight', 'CriticComment', 'CriticSubstitute',
]);

export const critic: LiveConstruct = {
  name: 'critic',

  enter(cx: BuildContext, node: SyntaxNodeRef): boolean | undefined {
    if (!CRITIC_NODES.has(node.name)) return undefined;
    if (node.to - node.from < 6) return false;
    if (cx.touchesRevealed(node.from, node.to)) return false;
    cx.push(conceal.range(node.from, node.from + 3));
    cx.push(conceal.range(node.to - 3, node.to));
    return false;
  },
};
