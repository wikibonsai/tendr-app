/**
 * cm-header-links — the two pure helpers behind the referenced-header gutter.
 * referencedHeaderSlugs reads caudex's inverse index (a fake cdx drives it);
 * referencedHeadingLines maps doc headings → marked lines (fence/setext aware)
 */
import { describe, it, expect } from 'vitest';
import { referencedHeaderSlugs, referencedHeadingLines, referencedHeadingAt } from '$lib/gui/tools/editor/codemirror/cm-header-links';

/**
 * a minimal caudex stand-in: backlinks/backembeds return the inbound EDGES to a
 * target id, each carrying its `header` (matching the real caudex return shape)
 */
function fakeCdx(edges: { links?: any[]; embeds?: any[] }): any {
  return {
    backlinks: (id: string) => (edges.links ?? []).filter((e: any) => e.id === id),
    backembeds: (id: string) => (edges.embeds ?? []).filter((e: any) => e.id === id),
  };
}

describe('referencedHeaderSlugs', () => {

  it('collects the slugs of every inbound #header fragment (links + embeds)', () => {
    const cdx = fakeCdx({
      links: [{ id: 'target', header: 'My Header' }],
      embeds: [{ id: 'target', header: 'Other Section' }],
    });
    expect(referencedHeaderSlugs(cdx, 'target')).toEqual(new Set(['my-header', 'other-section']));
  });

  it('slug-collapses case / spaces / hyphens so #my-header and ## My Header are one key', () => {
    const cdx = fakeCdx({
      links: [{ id: 'target', header: 'My Header' }, { id: 'target', header: 'my-header' }],
    });
    expect(referencedHeaderSlugs(cdx, 'target')).toEqual(new Set(['my-header']));
  });

  it('ignores refs with no header, and refs to OTHER targets', () => {
    const cdx = fakeCdx({
      links: [{ id: 'target' }, { id: 'other', header: 'Elsewhere' }],
    });
    expect(referencedHeaderSlugs(cdx, 'target')).toEqual(new Set());
  });

  it('returns an empty set when nothing references the node', () => {
    const cdx = fakeCdx({ links: [{ id: 'other', header: 'X' }] });
    expect(referencedHeaderSlugs(cdx, 'target')).toEqual(new Set());
  });

});

describe('referencedHeadingLines', () => {

  it('marks heading lines whose slug is referenced (0-indexed, ascending)', () => {
    const doc = '# Intro\n'
              + '\n'
              + '## My Header\n'
              + '\n'
              + 'text\n'
              + '\n'
              + '## Unreferenced\n'
              + '\n'
              + '### Other Section';
    const lines = referencedHeadingLines(doc, new Set(['my-header', 'other-section']));
    expect(lines).toEqual([2, 8]);
  });

  it('is fence-aware: a same-named heading inside a code fence is not marked', () => {
    const doc = '## My Header\n'
              + '\n'
              + '```\n'
              + '## My Header\n'
              + '```';
    expect(referencedHeadingLines(doc, new Set(['my-header']))).toEqual([0]);
  });

  it('matches a setext heading by slug', () => {
    const doc = 'My Header\n'
              + '=========\n'
              + '\n'
              + 'body';
    expect(referencedHeadingLines(doc, new Set(['my-header']))).toEqual([0]);
  });

  it('short-circuits to empty when there are no referenced slugs', () => {
    expect(referencedHeadingLines(
      '# Intro\n'
    + '## Section',
      new Set(),
    )).toEqual([]);
  });

});

describe('referencedHeadingAt', () => {

  const doc = '# Intro\n'
            + '\n'
            + '## My Header\n'
            + '\n'
            + 'text';
  it('returns the heading text when that line is a referenced heading', () => {
    expect(referencedHeadingAt(doc, 2, new Set(['my-header']))).toBe('My Header');
  });

  it('returns null for a non-heading line, an unreferenced heading, or no slugs', () => {
    expect(referencedHeadingAt(doc, 4, new Set(['my-header']))).toBeNull();   // body line
    expect(referencedHeadingAt(doc, 0, new Set(['my-header']))).toBeNull();   // heading, not referenced
    expect(referencedHeadingAt(doc, 2, new Set())).toBeNull();                // no referenced slugs
  });

});
