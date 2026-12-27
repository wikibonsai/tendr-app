/**
 * folding — closable sections in the editor. lang-markdown ships fold ranges
 * for heading sections, fences, blockquotes, and tables, but deliberately skips
 * lists; this adds per-ListItem folding so index-file outlines collapse like
 * subtrees (matching the knowtree view), and bundles the gutter + keymap
 */
import type { EditorState, Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { codeFolding, foldGutter, foldKeymap, foldService, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';

/**
 * fold range for the list item that BEGINS on the given line: from the end of
 * that first line to the end of the item's subtree (nested lists are children
 * of the ListItem node). Null when the line doesn't start a list item, or the
 * item has nothing past its first line
 */
export function listItemFoldRange(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): { from: number, to: number } | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(lineEnd, -1); node; node = node.parent) {
    // parent begins on an earlier line — its fold belongs to that line, stop
    if (node.from < lineStart) { break; }
    if (node.type.name !== 'ListItem') { continue; }
    if (node.to > lineEnd) { return { from: lineEnd, to: node.to }; }
    return null;
  }
  return null;
}

/**
 * fold bundle: list-item fold source + heading/fence folds via the language,
 * chevron gutter, and the standard fold keybindings
 */
export function folding(): Extension[] {
  return [
    codeFolding(),
    foldGutter({
      openText: '⌄',
      closedText: '›',
    }),
    foldService.of(listItemFoldRange),
    keymap.of(foldKeymap),
  ];
}
