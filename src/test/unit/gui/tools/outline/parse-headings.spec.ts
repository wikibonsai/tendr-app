import { describe, it, expect } from 'vitest';
import { parseHeadings } from '$lib/gui/tools/outline/parse-headings';


describe('parseHeadings', () => {

  it('returns empty array for empty content', () => {
    expect(parseHeadings('')).toEqual([]);
  });

  it('returns empty array for content with no headings', () => {
    expect(parseHeadings(
      'Just text.\n'
    + 'More text.',
    )).toEqual([]);
  });

  it('parses a single h1', () => {
    const result = parseHeadings('# Title');
    expect(result).toHaveLength(1);
    expect(result[0].level).toBe(1);
    expect(result[0].text).toBe('Title');
    expect(result[0].line).toBe(0);
    expect(result[0].children).toEqual([]);
  });

  it('parses all heading levels', () => {
    const mkdn = '# H1\n'
               + '## H2\n'
               + '### H3\n'
               + '#### H4\n'
               + '##### H5\n'
               + '###### H6';
    const result = parseHeadings(mkdn);
    // H2-H6 are nested under their parents
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('H1');
    expect(result[0].children).toHaveLength(1);
    expect(result[0].children[0].text).toBe('H2');
    expect(result[0].children[0].children[0].text).toBe('H3');
  });

  it('nests children under parent headings', () => {
    const mkdn = '# Parent\n'
               + '## Child A\n'
               + '## Child B';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].children).toHaveLength(2);
    expect(result[0].children[0].text).toBe('Child A');
    expect(result[0].children[1].text).toBe('Child B');
  });

  it('handles multiple top-level headings', () => {
    const mkdn = '# First\n'
               + '## Sub\n'
               + '# Second\n'
               + '## Sub2';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(2);
    expect(result[0].text).toBe('First');
    expect(result[0].children).toHaveLength(1);
    expect(result[1].text).toBe('Second');
    expect(result[1].children).toHaveLength(1);
  });

  it('handles level jumps (h1 → h3, no h2)', () => {
    const mkdn = '# Top\n'
               + '### Skipped h2';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    // h3 nests under h1 since there's no h2
    expect(result[0].children).toHaveLength(1);
    expect(result[0].children[0].text).toBe('Skipped h2');
    expect(result[0].children[0].level).toBe(3);
  });

  it('handles ascending levels (h3 → h1)', () => {
    const mkdn = '### Deep\n'
               + '# Shallow';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(2);
    expect(result[0].text).toBe('Deep');
    expect(result[1].text).toBe('Shallow');
  });

  it('strips trailing hashes', () => {
    const mkdn = '## Heading ##\n'
               + '### Another ###';
    const result = parseHeadings(mkdn);
    expect(result[0].text).toBe('Heading');
    expect(result[0].children[0].text).toBe('Another');
  });

  it('skips headings inside fenced code blocks', () => {
    const mkdn = '# Real\n'
               + '```\n'
               + '# Fake\n'
               + '## Also Fake\n'
               + '```\n'
               + '## Also Real';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Real');
    expect(result[0].children).toHaveLength(1);
    expect(result[0].children[0].text).toBe('Also Real');
  });

  it('handles multiple code blocks', () => {
    const mkdn = '# Before\n'
               + '```\n'
               + '# Skip1\n'
               + '```\n'
               + '## Middle\n'
               + '```js\n'
               + '# Skip2\n'
               + '```\n'
               + '### After';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Before');
    expect(result[0].children).toHaveLength(1);
    expect(result[0].children[0].text).toBe('Middle');
    expect(result[0].children[0].children).toHaveLength(1);
    expect(result[0].children[0].children[0].text).toBe('After');
  });

  it('ignores lines without space after hashes', () => {
    const mkdn = '#NoSpace\n'
               + '## Valid';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Valid');
  });

  it('ignores 7+ hashes', () => {
    const mkdn = '####### Not valid\n'
               + '###### H6 Valid';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('H6 Valid');
  });

  it('parses setext headings (text line, correct levels and nesting)', () => {
    const mkdn = 'Setext H1\n'
               + '=========\n'
               + '\n'
               + 'body.\n'
               + '\n'
               + 'Setext H2\n'
               + '---------';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Setext H1');
    expect(result[0].level).toBe(1);
    expect(result[0].line).toBe(0);
    expect(result[0].children).toHaveLength(1);
    expect(result[0].children[0].text).toBe('Setext H2');
    expect(result[0].children[0].level).toBe(2);
    expect(result[0].children[0].line).toBe(5);
  });

  it('nests atx under setext and vice versa', () => {
    const mkdn = 'Top\n'
               + '===\n'
               + '\n'
               + '## Atx Child\n'
               + '\n'
               + 'Another Top\n'
               + '===========';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(2);
    expect(result[0].text).toBe('Top');
    expect(result[0].children[0].text).toBe('Atx Child');
    expect(result[1].text).toBe('Another Top');
  });

  it('preserves line numbers', () => {
    const mkdn = 'text\n'
               + '\n'
               + '# Heading on line 2\n'
               + '\n'
               + 'more text\n'
               + '\n'
               + '## Sub on line 6';
    const result = parseHeadings(mkdn);
    expect(result[0].line).toBe(2);
    expect(result[0].children[0].line).toBe(6);
  });

  it('handles deeply nested structure', () => {
    const mkdn = '# L1\n'
               + '## L2\n'
               + '### L3\n'
               + '#### L4\n'
               + '### Back to L3\n'
               + '## Back to L2';
    const result = parseHeadings(mkdn);
    expect(result).toHaveLength(1);
    const l1 = result[0];
    expect(l1.children).toHaveLength(2); // two h2s
    expect(l1.children[0].children).toHaveLength(2); // two h3s under first h2
    expect(l1.children[0].children[0].children).toHaveLength(1); // one h4 under first h3
  });

});
