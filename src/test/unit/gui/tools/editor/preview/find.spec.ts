/**
 * find in the rendered preview: the matcher runs over the preview DOM's text, so a
 * match can cross inline markup (`foo **bar**`), and the bar steps through matches
 * with wraparound
 */
import { describe, it, expect } from 'vitest';
import { findTextRanges, stepMatch } from '$lib/gui/tools/editor/preview/find';

function rootOf(html: string): HTMLDivElement {
  const root: HTMLDivElement = document.createElement('div');
  root.innerHTML = html;
  return root;
}

interface FindCase {
  name: string;
  html: string;
  query: string;
  expected: string[];
}

const CASES: FindCase[] = [
  { name: 'every match in a paragraph',              html: '<p>a tree, a tree</p>',               query: 'tree',    expected: ['tree', 'tree'] },
  { name: 'case-insensitive',                        html: '<p>Tree TREE tree</p>',               query: 'tree', expected: ['Tree', 'TREE', 'tree'] },
  { name: 'matches across inline markup',            html: '<p>foo <strong>bar</strong> baz</p>', query: 'o bar b', expected: ['o bar b'] },
  { name: 'matches across blocks in document order', html: '<h1>seed</h1><p>a seed</p>',          query: 'seed',    expected: ['seed', 'seed'] },
  { name: 'EDGE: matches do not overlap',            html: '<p>aaaa</p>',                         query: 'aa',      expected: ['aa', 'aa'] },
  { name: 'EDGE: link text matches',                 html: '<p><a href="/x">wiki link</a></p>',   query: 'link',    expected: ['link'] },
  { name: 'EDGE: regex characters are literal',      html: '<p>a.b axb (c)</p>',                  query: 'a.b',     expected: ['a.b'] },
  { name: 'EDGE: a case fold that changes length keeps later offsets', html: '<p>İ seed</p>',     query: 'seed',    expected: ['seed'] },
  { name: 'EDGE: attribute text is not searched',    html: '<p><img alt="tree" src="x.png"></p>', query: 'tree',    expected: [] },
  { name: 'FAILURE: an empty query matches nothing', html: '<p>tree</p>',                         query: '',        expected: [] },
  { name: 'FAILURE: no match yields no ranges',      html: '<p>tree</p>',                         query: 'root',    expected: [] },
];

describe('preview/find: findTextRanges', () => {

  it.each(CASES)('$name', ({ html, query, expected }) => {
    const ranges: Range[] = findTextRanges(rootOf(html), query);
    expect(ranges.map((r: Range): string => r.toString())).toEqual(expected);
  });

  it('a range spanning markup starts and ends in the right text nodes', () => {
    const root: HTMLDivElement = rootOf('<p>foo <strong>bar</strong> baz</p>');
    const [range] = findTextRanges(root, 'o bar b');
    expect(range.startContainer.textContent).toBe('foo ');
    expect(range.startOffset).toBe(2);
    expect(range.endContainer.textContent).toBe(' baz');
    expect(range.endOffset).toBe(2);
  });

});

interface StepCase {
  name: string;
  current: number;
  count: number;
  dir: 1 | -1;
  expected: number;
}

const STEPS: StepCase[] = [
  { name: 'next moves forward',                    current: 0,  count: 3, dir: 1,  expected: 1 },
  { name: 'prev moves back',                       current: 2,  count: 3, dir: -1, expected: 1 },
  { name: 'EDGE: next wraps past the last',        current: 2,  count: 3, dir: 1,  expected: 0 },
  { name: 'EDGE: prev wraps past the first',       current: 0,  count: 3, dir: -1, expected: 2 },
  { name: 'EDGE: next from no selection is first', current: -1, count: 3, dir: 1,  expected: 0 },
  { name: 'EDGE: prev from no selection is last',  current: -1, count: 3, dir: -1, expected: 2 },
  { name: 'FAILURE: no matches selects nothing',   current: 0,  count: 0, dir: 1,  expected: -1 },
];

describe('preview/find: stepMatch', () => {

  it.each(STEPS)('$name', ({ current, count, dir, expected }) => {
    expect(stepMatch(current, count, dir)).toBe(expected);
  });

});
