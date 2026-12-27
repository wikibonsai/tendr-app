import { describe, it, expect } from 'vitest';
import { extractTags, buildTagIndex } from '$lib/gui/tools/tags/tag-index';

describe('tag-index: extractTags', () => {

  it('extracts tags with 0-based line/col and full #tag length', () => {
    const tags = extractTags(
      '/v/a.md',
      'intro #todo\n'
    + 'body',
    );
    expect(tags).toEqual([
      { tag: 'todo', loc: { path: '/v/a.md', line: 0, col: 6, length: 5 } },
    ]);
  });

  it('matches at start-of-line and after whitespace; several per line', () => {
    const tags = extractTags('/v/a.md', '#a then #b');
    expect(tags.map(t => t.tag)).toEqual(['a', 'b']);
    expect(tags.map(t => t.loc.col)).toEqual([0, 8]);
  });

  it('headings, header-wikilinks, and url fragments are NOT tags', () => {
    expect(extractTags('/v/a.md', '# Heading')).toEqual([]);          // space after #
    expect(extractTags('/v/a.md', 'see [[note#header]]')).toEqual([]); // letter before #
    expect(extractTags('/v/a.md', 'at example.com#frag')).toEqual([]); // ditto
    expect(extractTags('/v/a.md', 'x #123')).toEqual([]);              // must start with a letter
  });

  it('allows nested and dashed names, preserving case', () => {
    const tags = extractTags('/v/a.md', '#proj/front-end #Todo');
    expect(tags.map(t => t.tag)).toEqual(['proj/front-end', 'Todo']);
  });

});

describe('tag-index: buildTagIndex', () => {

  it('merges occurrences across files, keyed by bare tag name', () => {
    const index = buildTagIndex({
      '/v/b.md': 'x #todo y #todo',
      '/v/a.md': '#todo\n'
               + '#idea',
    });
    expect([...index.keys()].sort()).toEqual(['idea', 'todo']);
    expect(index.get('todo')!.length).toBe(3);
    expect(index.get('idea')!.length).toBe(1);
  });

  it('locations come in stable path order, then line order', () => {
    const index = buildTagIndex({
      '/v/b.md': '#t',
      '/v/a.md': 'x\n'
               + '#t',
    });
    expect(index.get('t')!.map(l => l.path)).toEqual(['/v/a.md', '/v/b.md']);
    expect(index.get('t')![0].line).toBe(1);
  });

  it('untagged vault yields an empty index', () => {
    expect(buildTagIndex({ '/v/a.md': 'plain prose' }).size).toBe(0);
  });

});
