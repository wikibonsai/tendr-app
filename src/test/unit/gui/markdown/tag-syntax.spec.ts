/**
 * tests for TAG_RE — the shared inline #tag syntax used by both the Tags view's index
 * (tools/tags/tag-index) and the editor's highlighter (codemirror/cm-tags). Locks the
 * boundary cases that keep it off headings / header-wikilinks / url fragments
 */
import { describe, it, expect } from 'vitest';
import { TAG_RE } from '$lib/gui/markdown/tag-syntax';

/** collect the captured tag texts (group 1) from a single line */
function tags(line: string): string[] {
  TAG_RE.lastIndex = 0;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = TAG_RE.exec(line)) !== null) out.push(m[1]);
  return out;
}

describe('TAG_RE', () => {

  it('matches a #tag at line start and after whitespace', () => {
    expect(tags('#todo')).toEqual(['#todo']);
    expect(tags('intro #todo and #done')).toEqual(['#todo', '#done']);
  });

  it('supports nested (slash) tags and hyphens', () => {
    expect(tags('#proj/front-end #Todo')).toEqual(['#proj/front-end', '#Todo']);
  });

  it('ignores a heading (space after #)', () => {
    expect(tags('# Heading')).toEqual([]);
  });

  it('ignores a header wikilink (# preceded by a letter)', () => {
    expect(tags('see [[note#header]]')).toEqual([]);
  });

  it('ignores a url fragment', () => {
    expect(tags('at example.com#frag')).toEqual([]);
  });

  it('requires a leading letter (not a digit)', () => {
    expect(tags('x #123')).toEqual([]);
  });

});
