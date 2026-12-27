import { describe, it, expect } from 'vitest';

import { twine } from '@wikibonsai/synth-core';
import type { forage } from '@wikibonsai/synth-core';

import { buildRow } from '$lib/gui/tools/search/search-rows';
import type { SearchFile, SearchRow } from '$lib/gui/tools/search/search-rows';

/**
 * hand-built search files — matches are (line + col spans), the shape the search
 * command answers; buildRow maps them to absolute offsets in the content
 */
function makeResult(matches: forage.SearchMatch[]): SearchFile {
  return {
    uri: 'notes/fixture.md',
    name: 'fixture.md',
    matches,
    score: 1,
  };
}

describe('computeLineStarts — first-char offset of each line', () => {

  it('empty string → single line starting at 0', () => {
    expect(twine.computeLineStarts('')).toEqual([0]);
  });

  it('single line (no newline) → [0]', () => {
    expect(twine.computeLineStarts('abc')).toEqual([0]);
  });

  it('two lines — the second starts just after the newline', () => {
    expect(twine.computeLineStarts(
      'ab\n'
    + 'cd',
    )).toEqual([0, 3]);
  });

  it('multiple lines of varying length', () => {
    expect(twine.computeLineStarts(
      'a\n'
    + 'bb\n'
    + 'ccc',
    )).toEqual([0, 2, 5]);
  });

  it('trailing newline opens a (possibly empty) final line', () => {
    expect(twine.computeLineStarts('a\n')).toEqual([0, 2]);
  });

});

describe('buildRow — match spans (line/col) → positioned occurrences', () => {

  it('single match, single span on line 0', () => {
    const match: forage.SearchMatch = { line: 0, lineText: 'hello world', spans: [{ col: 6, length: 5 }] };
    const result: SearchFile = makeResult([match]);
    const row: SearchRow = buildRow(result, 'hello world');
    expect(row.result).toBe(result);
    expect(row.refs).toEqual([{ position: 6, length: 5 }]);
    expect(row.matchAt.get(6)).toBe(match);
    expect(row.matchAt.size).toBe(1);
  });

  it('multiple spans on one line → one occurrence per span, all mapped to the same match', () => {
    const match: forage.SearchMatch = { line: 0, lineText: 'foo bar foo', spans: [{ col: 0, length: 3 }, { col: 8, length: 3 }] };
    const row: SearchRow = buildRow(makeResult([match]), 'foo bar foo');
    expect(row.refs).toEqual([
      { position: 0, length: 3 },
      { position: 8, length: 3 },
    ]);
    expect(row.matchAt.get(0)).toBe(match);
    expect(row.matchAt.get(8)).toBe(match);
  });

  it('matches across multiple lines — positions offset by each line start', () => {
    // content:  'foo\nbar foo\nfoo'
    // starts:    0    4        12
    const content: string = 'foo\n'
                          + 'bar foo\n'
                          + 'foo';
    const m0: forage.SearchMatch = { line: 0, lineText: 'foo', spans: [{ col: 0, length: 3 }] };
    const m1: forage.SearchMatch = { line: 1, lineText: 'bar foo', spans: [{ col: 4, length: 3 }] };
    const m2: forage.SearchMatch = { line: 2, lineText: 'foo', spans: [{ col: 0, length: 3 }] };
    const row: SearchRow = buildRow(makeResult([m0, m1, m2]), content);
    expect(row.refs).toEqual([
      { position: 0, length: 3 },   // line 0 → base 0
      { position: 8, length: 3 },   // line 1 → base 4 + col 4
      { position: 12, length: 3 },  // line 2 → base 12 (line-start boundary)
    ]);
    expect(row.matchAt.get(0)).toBe(m0);
    expect(row.matchAt.get(8)).toBe(m1);
    expect(row.matchAt.get(12)).toBe(m2);
  });

  it('a match on a later line offsets from that line start (vs line 0)', () => {
    const later: forage.SearchMatch = { line: 1, lineText: 'foo', spans: [{ col: 0, length: 3 }] };
    const row: SearchRow = buildRow(
      makeResult([later]),
      'x\n'
    + 'foo',
    );
    expect(row.refs).toEqual([{ position: 2, length: 3 }]);
  });

  it('a match line beyond the content falls back to base 0 (characterized)', () => {
    const beyond: forage.SearchMatch = { line: 5, lineText: 'other', spans: [{ col: 2, length: 5 }] };
    const row: SearchRow = buildRow(makeResult([beyond]), 'only one line');
    expect(row.refs).toEqual([{ position: 2, length: 5 }]);
  });

});
