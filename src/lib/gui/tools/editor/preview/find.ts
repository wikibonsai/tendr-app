/**
 * find in the rendered preview. Matching runs over the concatenated text of the
 * preview DOM, so a match can cross inline markup; each match maps back to a DOM
 * Range for the CSS Custom Highlight API to paint
 */
import { twine } from '@wikibonsai/synth-core';

interface TextSpan {
  node: Text;
  start: number;
}

/** every case-insensitive, non-overlapping match of `query` in `root`'s text, in document order */
export function findTextRanges(root: Node, query: string): Range[] {
  if (!query) return [];
  const spans: TextSpan[] = [];
  let text: string = '';
  const walker: TreeWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node: Node | null = walker.nextNode(); node; node = walker.nextNode()) {
    spans.push({ node: node as Text, start: text.length });
    text += (node as Text).data;
  }
  // a regex over the original text, not toLowerCase: some case folds change length
  const rgx: RegExp = new RegExp(twine.escapeRegex(query), 'giu');
  const ranges: Range[] = [];
  let spanIdx: number = 0;
  for (const match of text.matchAll(rgx)) {
    const at: number = match.index;
    const end: number = at + match[0].length;
    while (spans[spanIdx].start + spans[spanIdx].node.length <= at) spanIdx++;
    let endIdx: number = spanIdx;
    while (spans[endIdx].start + spans[endIdx].node.length < end) endIdx++;
    const range: Range = document.createRange();
    range.setStart(spans[spanIdx].node, at - spans[spanIdx].start);
    range.setEnd(spans[endIdx].node, end - spans[endIdx].start);
    ranges.push(range);
  }
  return ranges;
}

/** the match index after stepping `dir` from `current`, wrapping; -1 when there are none */
export function stepMatch(current: number, count: number, dir: 1 | -1): number {
  if (count === 0) return -1;
  if (current < 0) return dir === 1 ? 0 : count - 1;
  return (current + dir + count) % count;
}
