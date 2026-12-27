import { describe, it, expect } from 'vitest';
import { frontmatterValueRanges } from '$lib/gui/tools/editor/codemirror/cm-frontmatter-values';

/** helper: return the substrings the ranges select, for readable assertions */
function vals(text: string): string[] {
  return frontmatterValueRanges(text).map(([f, t]) => text.slice(f, t));
}

describe('frontmatterValueRanges', () => {

  it('selects the value span of each key: value line in the leading frontmatter', () => {
    const text = '---\n'
               + 'title: untitled\n'
               + 'id: abc123\n'
               + '---\n'
               + '\n'
               + 'body: not frontmatter';
    expect(vals(text)).toEqual(['untitled', 'abc123']);
  });

  it('skips blank values (a bare `key:`)', () => {
    const text = '---\n'
               + 'title: untitled\n'
               + 'id:\n'
               + 'ctime:\n'
               + '---\n';
    expect(vals(text)).toEqual(['untitled']);
  });

  it('keeps a value that contains colons (timestamp) whole', () => {
    const text = '---\n'
               + 'mtime: 2026-09-09 20:15:03 -04:00\n'
               + '---\n';
    expect(vals(text)).toEqual(['2026-09-09 20:15:03 -04:00']);
  });

  it('includes quoted values (span the quotes too)', () => {
    const text = '---\n'
               + 'title: "Note: Sub"\n'
               + '---\n';
    expect(vals(text)).toEqual(['"Note: Sub"']);
  });

  it('is empty when the doc has no leading frontmatter', () => {
    expect(frontmatterValueRanges(
      '# Heading\n'
    + '\n'
    + 'title: not fm\n',
    )).toEqual([]);
    expect(frontmatterValueRanges(
      '---\n'
    + 'title: unterminated\n',
    )).toEqual([]); // no closing ---
  });

  it('a normal block still yields its ranges under the twine fence rule (trailing fence whitespace allowed)', () => {
    expect(vals(
      '---  \n'
    + 'title: untitled\n'
    + '--- \n'
    + 'body',
    )).toEqual(['untitled']);
  });

  it('a `---` / `Title` / `---` block is a horizontal rule and a heading, not frontmatter (no ranges)', () => {
    expect(frontmatterValueRanges(
      '---\n'
    + 'Title\n'
    + '---\n'
    + '\n'
    + 'body',
    )).toEqual([]);
  });

  it('a closed block whose yaml is one quoted scalar is markdown, not frontmatter (no ranges)', () => {
    expect(frontmatterValueRanges(
      '---\n'
    + '"title: x"\n'
    + '---\n',
    )).toEqual([]);
  });

  it('an indented `---` is not a fence: no block opens, and an indented close leaves it unclosed', () => {
    expect(frontmatterValueRanges(
      ' ---\n'
    + 'title: x\n'
    + '---\n',
    )).toEqual([]);
    expect(frontmatterValueRanges(
      '---\n'
    + 'title: x\n'
    + ' ---\n',
    )).toEqual([]);
  });

  it('does not select list items or the fences themselves', () => {
    const text = '---\n'
               + 'tags:\n'
               + '  - one\n'
               + '  - two\n'
               + '---\n';
    expect(vals(text)).toEqual([]); // `tags:` is blank; `- one` is not a key: value
  });

  it('offsets index into the text (round-trip)', () => {
    const text = '---\n'
               + 'title: Deep Work\n'
               + '---\n';
    const [[from, to]] = frontmatterValueRanges(text);
    expect(text.slice(from, to)).toBe('Deep Work');
  });

});
