import { describe, it, expect } from 'vitest';
import { buildTagIndex } from '$lib/gui/tools/tags/tag-index';
import { buildTagRows } from '$lib/gui/tools/tags/tag-rows';
import type { TagRow } from '$lib/gui/tools/tags/tag-rows';

describe('tag-rows: buildTagRows', () => {

  it('single tag in one file: one row, one file entry, count 1', () => {
    const rows: TagRow[] = buildTagRows(buildTagIndex({ '/v/a.md': 'x #todo' }), '');
    expect(rows).toHaveLength(1);
    expect(rows[0].tag).toBe('todo');
    expect(rows[0].total).toBe(1);
    expect(rows[0].files).toHaveLength(1);
    expect(rows[0].files[0].path).toBe('/v/a.md');
    expect(rows[0].files[0].base).toBe('a');
    expect(rows[0].files[0].count).toBe(1);
  });

  it('single tag across files: one file row per path, correct counts', () => {
    const rows: TagRow[] = buildTagRows(buildTagIndex({
      '/v/a.md': '#todo',
      '/v/b.md': '#todo x #todo',
    }), '');
    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(3);
    expect(rows[0].files.map(f => [f.path, f.count])).toEqual([
      ['/v/a.md', 1],
      ['/v/b.md', 2],
    ]);
  });

  it('same tag twice in one file dedupes to one row; first = first occurrence', () => {
    const rows: TagRow[] = buildTagRows(
      buildTagIndex({
        '/v/a.md': '#t\n'
                 + 'mid #t',
      }),
      '',
    );
    expect(rows[0].files).toHaveLength(1);
    expect(rows[0].files[0].count).toBe(2);
    expect(rows[0].files[0].first).toEqual({ path: '/v/a.md', line: 0, col: 0, length: 2 });
  });

  it('filter narrows tags case-insensitively (substring match)', () => {
    const index = buildTagIndex({ '/v/a.md': '#Todo #idea #today' });
    const rows: TagRow[] = buildTagRows(index, 'tod');
    expect(rows.map(r => r.tag).sort()).toEqual(['Todo', 'today']);
    expect(buildTagRows(index, 'zzz')).toEqual([]);
  });

  it('filter preserves per-file counts and totals', () => {
    const rows: TagRow[] = buildTagRows(buildTagIndex({
      '/v/a.md': '#todo #todo #idea',
    }), 'todo');
    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(2);
    expect(rows[0].files[0].count).toBe(2);
  });

  it('sorts most-used first with alpha tiebreak', () => {
    const rows: TagRow[] = buildTagRows(buildTagIndex({
      '/v/a.md': '#b #b #c #a #c',
    }), '');
    expect(rows.map(r => r.tag)).toEqual(['b', 'c', 'a']);
  });

  it('empty index yields empty rows', () => {
    expect(buildTagRows(new Map(), '')).toEqual([]);
  });

});
