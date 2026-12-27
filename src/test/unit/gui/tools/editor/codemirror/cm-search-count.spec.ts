import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';
import { countMatches, formatMatchCount, MATCH_COUNT_CAP } from '$lib/gui/tools/editor/codemirror/cm-search-count';

function state(doc: string, anchor: number = 0, head: number = anchor): EditorState {
  return EditorState.create({ doc, selection: { anchor, head } });
}

describe('cm-search-count: countMatches', () => {

  it('totals every match in the doc', () => {
    const s = state('foo bar foo baz foo');
    const q = new SearchQuery({ search: 'foo' });
    expect(countMatches(s, q)).toEqual({ total: 3, current: 0, capped: false });
  });

  it('current = 1-based index of the exactly-selected match', () => {
    // selection sits on the SECOND 'foo' (offsets 8..11)
    const s = state('foo bar foo baz foo', 8, 11);
    const q = new SearchQuery({ search: 'foo' });
    expect(countMatches(s, q)).toEqual({ total: 3, current: 2, capped: false });
  });

  it('a cursor merely near a match is not "on" it', () => {
    const s = state('foo bar foo baz foo', 9, 9);
    const q = new SearchQuery({ search: 'foo' });
    expect(countMatches(s, q).current).toBe(0);
  });

  it('empty or invalid query counts nothing', () => {
    const s = state('foo foo');
    expect(countMatches(s, new SearchQuery({ search: '' }))).toEqual({ total: 0, current: 0, capped: false });
    expect(countMatches(s, new SearchQuery({ search: '(', regexp: true }))).toEqual({ total: 0, current: 0, capped: false });
  });

  it('respects query flags (case)', () => {
    const s = state('Foo foo FOO');
    expect(countMatches(s, new SearchQuery({ search: 'foo' })).total).toBe(3);
    expect(countMatches(s, new SearchQuery({ search: 'foo', caseSensitive: true })).total).toBe(1);
  });

  it('caps the walk on pathological docs', () => {
    const s = state('a'.repeat(MATCH_COUNT_CAP + 50));
    const q = new SearchQuery({ search: 'a' });
    const c = countMatches(s, q);
    expect(c.total).toBe(MATCH_COUNT_CAP);
    expect(c.capped).toBe(true);
  });

});

describe('cm-search-count: formatMatchCount', () => {

  it('renders k/n', () => {
    expect(formatMatchCount({ total: 5, current: 2, capped: false })).toBe('2/5');
    expect(formatMatchCount({ total: 3, current: 0, capped: false })).toBe('0/3');
  });

  it('no matches renders 0/0', () => {
    expect(formatMatchCount({ total: 0, current: 0, capped: false })).toBe('0/0');
  });

  it('capped totals get a +', () => {
    expect(formatMatchCount({ total: MATCH_COUNT_CAP, current: 1, capped: true })).toBe(`1/${MATCH_COUNT_CAP}+`);
  });

});
