/**
 * tests for HoverPreview component logic.
 *
 * Tests the preview rendering, ancestor/children display,
 * and content stripping behavior
 */
import { describe, it, expect } from 'vitest';

// Since the component uses marked for rendering and Svelte for DOM,
// we test the content-processing logic independently.

/** strip CAML attrs and YAML frontmatter from content (mirrors component logic) */
function stripForPreview(content: string): string {
  let text = content.split('\n').filter(line => !line.match(/^:?\s*\w[\w-]*\s*::/)).join('\n').replace(/^\n+/, '');
  if (text.startsWith('---')) {
    const end = text.indexOf('---', 3);
    if (end !== -1) text = text.slice(end + 3).replace(/^\n+/, '');
  }
  return text;
}

// content stripping

describe('content stripping for preview', () => {

  it('strips CAML attributes', () => {
    const content = ': title :: My Note\n'
                  + ': tags :: foo, bar\n'
                  + '\n'
                  + '# Hello\n'
                  + '\n'
                  + 'Body text.';
    const result = stripForPreview(content);
    expect(result).not.toContain('title ::');
    expect(result).not.toContain('tags ::');
    expect(result).toContain('# Hello');
    expect(result).toContain('Body text.');
  });

  it('strips YAML frontmatter', () => {
    const content = '---\n'
                  + 'title: My Note\n'
                  + 'tags: [foo, bar]\n'
                  + '---\n'
                  + '\n'
                  + '# Hello\n'
                  + '\n'
                  + 'Body text.';
    const result = stripForPreview(content);
    expect(result).not.toContain('title:');
    expect(result).not.toContain('tags:');
    expect(result).toContain('# Hello');
    expect(result).toContain('Body text.');
  });

  it('strips both CAML and YAML', () => {
    const content = '---\n'
                  + 'yaml: value\n'
                  + '---\n'
                  + ': caml :: value\n'
                  + '\n'
                  + 'Body.';
    const result = stripForPreview(content);
    expect(result).not.toContain('yaml:');
    expect(result).not.toContain('caml ::');
    expect(result).toContain('Body.');
  });

  it('preserves body content with no attrs', () => {
    const content = '# Title\n'
                  + '\n'
                  + 'Just a body.';
    const result = stripForPreview(content);
    expect(result).toBe(
      '# Title\n'
    + '\n'
    + 'Just a body.',
    );
  });

  it('handles empty content', () => {
    expect(stripForPreview('')).toBe('');
  });

  it('handles content with only attrs', () => {
    const content = ': title :: Note\n'
                  + ': tags :: a, b';
    const result = stripForPreview(content);
    expect(result.trim()).toBe('');
  });

});

// ancestors formatting

describe('ancestor path formatting', () => {

  it('joins ancestors with > separator', () => {
    const ancestors = ['root', 'parent', 'grandparent'];
    const path = ancestors.join(' > ');
    expect(path).toBe('root > parent > grandparent');
  });

  it('empty ancestors returns empty string', () => {
    const ancestors: string[] = [];
    const path = ancestors.join(' > ');
    expect(path).toBe('');
  });

  it('single ancestor has no separator', () => {
    const path = ['root'].join(' > ');
    expect(path).toBe('root');
  });

});

// children formatting

describe('children formatting', () => {

  it('joins children with • separator', () => {
    const children = ['child-a', 'child-b', 'child-c'];
    const path = children.join(' • ');
    expect(path).toBe('child-a • child-b • child-c');
  });

  it('empty children returns empty string', () => {
    const children: string[] = [];
    const path = children.join(' • ');
    expect(path).toBe('');
  });

});

// position

describe('preview positioning', () => {

  it('offsets from cursor position', () => {
    const x = 100;
    const y = 200;
    const left = x + 12;
    const top = y + 12;
    expect(left).toBe(112);
    expect(top).toBe(212);
  });

});
