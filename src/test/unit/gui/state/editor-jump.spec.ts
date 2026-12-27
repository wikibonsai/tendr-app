import { describe, it, expect } from 'vitest';
import { jumpLineFor, headerToLine, headingAtLine, hasHeader, makeIsInvalidHeader, makeResolveMkdnHeader } from '$lib/gui/state/editor-jump';

/**
 * per-view jump routing. A jump-to-line is TARGETED at a specific editor item (the focused
 * editor the outline/search resolved), so with multiple panes only the surface showing that
 * item consumes it. `jumpLineFor` is the whole routing decision, pure + unit-testable
 * without an editor
 */
describe('jumpLineFor — per-view jump routing', () => {

  it('returns the line when the jump targets THIS item', () => {
    expect(jumpLineFor({ itemId: 'A', line: 5 }, 'A')).toBe(5);
  });

  it('returns null when the jump targets ANOTHER item (no cross-pane consume)', () => {
    expect(jumpLineFor({ itemId: 'A', line: 5 }, 'B')).toBe(null);
  });

  it('returns null when nothing is pending', () => {
    expect(jumpLineFor(null, 'A')).toBe(null);
  });

  it('returns null for a non-positive line (nothing to jump to)', () => {
    expect(jumpLineFor({ itemId: 'A', line: 0 }, 'A')).toBe(null);
  });

});

/**
 * resolve a `#header` fragment to the 1-indexed source line of its heading, so a
 * header-level wikilink can drive a pendingJump. Slug-compared, so a slug fragment
 * (`intro-section`) and the raw heading text (`Intro Section`) both resolve.
 * getHeaders is fence-aware + setext-aware + 0-indexed; this returns 1-indexed
 */
describe('headerToLine — header fragment to jump line', () => {

  const doc = 'intro\n'
            + '\n'
            + '## Intro Section\n'
            + '\n'
            + 'text\n'
            + '### Deep Dive\n';

  it('resolves a raw-text header to its 1-indexed line', () => {
    expect(headerToLine(doc, 'Intro Section')).toBe(3);   // 0-based line 2 → 1-based 3
    expect(headerToLine(doc, 'Deep Dive')).toBe(6);
  });

  it('resolves a slugified fragment to the same line (slug-compared)', () => {
    expect(headerToLine(doc, 'intro-section')).toBe(3);
  });

  it('is case/format-insensitive via the slug', () => {
    expect(headerToLine(doc, 'INTRO  section')).toBe(3);
  });

  it('returns null when no heading matches', () => {
    expect(headerToLine(doc, 'Nonexistent')).toBe(null);
  });

  it('returns null for an empty header', () => {
    expect(headerToLine(doc, '')).toBe(null);
  });

  it('ignores a heading-looking line inside a code fence (fence-aware)', () => {
    const fenced = '```\n'
                 + '## Fenced\n'
                 + '```\n'
                 + '\n'
                 + '## Real\n';
    expect(headerToLine(fenced, 'Fenced')).toBe(null);
    expect(headerToLine(fenced, 'Real')).toBe(5);
  });

  it('resolves a setext header', () => {
    expect(headerToLine(
      'My Title\n'
    + '========\n'
    + '\n'
    + 'text\n',
      'My Title',
    )).toBe(1);
  });

});

describe('headingAtLine — heading at a 0-indexed source line', () => {

  const doc = '# Intro\n'
            + '\n'
            + '## Deep Dive\n'
            + '\n'
            + 'text';

  it('returns the heading at that line (text + level)', () => {
    const hit = headingAtLine(doc, 2);   // '## Deep Dive'
    expect(hit?.text).toBe('Deep Dive');
    expect(hit?.level).toBe(2);
  });

  it('returns null for a non-heading line or out of range', () => {
    expect(headingAtLine(doc, 1)).toBe(null);   // blank line
    expect(headingAtLine(doc, 4)).toBe(null);   // body
    expect(headingAtLine(doc, 99)).toBe(null);
  });

});

describe('hasHeader — header fragment vs a node\'s indexed heading texts', () => {

  const headers = ['Intro Section', 'Deep Dive'];

  it('matches the raw heading text', () => {
    expect(hasHeader(headers, 'Deep Dive')).toBe(true);
  });

  it('matches a slug-form fragment against a spaced heading (functional slug conversion)', () => {
    expect(hasHeader(headers, 'deep-dive')).toBe(true);
    expect(hasHeader(headers, 'intro-section')).toBe(true);
  });

  it('matches case-insensitively via the slug', () => {
    expect(hasHeader(headers, 'DEEP dive')).toBe(true);
  });

  it('a fragment matching NO heading is missing (the invalid case)', () => {
    expect(hasHeader(headers, 'missing sec')).toBe(false);
  });

  it('no indexed headers at all → missing', () => {
    expect(hasHeader(undefined, 'Deep Dive')).toBe(false);
    expect(hasHeader([], 'Deep Dive')).toBe(false);
  });

  it('an empty/unsluggable fragment never matches', () => {
    expect(hasHeader(headers, '')).toBe(false);
  });

});

describe('makeIsInvalidHeader — the one header-invalid classifier (caudex contents)', () => {

  const cdxWith = (headers: string[] | undefined) =>
    ({ find: () => ({ data: { headers } }) });

  it('missing header → invalid', () => {
    const isInvalidHeader = makeIsInvalidHeader(() => cdxWith(['Real Sec']));
    expect(isInvalidHeader('note', 'missing sec')).toBe(true);
  });

  it('present header (slug form) → not invalid', () => {
    const isInvalidHeader = makeIsInvalidHeader(() => cdxWith(['Real Sec']));
    expect(isInvalidHeader('note', 'real-sec')).toBe(false);
  });

  it('no node → not a header-invalid (the file-level gate owns it)', () => {
    const isInvalidHeader = makeIsInvalidHeader(() => ({ find: () => null }));
    expect(isInvalidHeader('missing', 'any')).toBe(false);
  });

  it('no caudex yet (pre-scan) → never invalid', () => {
    const isInvalidHeader = makeIsInvalidHeader(() => null);
    expect(isInvalidHeader('note', 'any')).toBe(false);
  });

});

describe('makeResolveMkdnHeader — the render-parser option, caudex-backed', () => {

  const cdxWith = (headers: string[] | undefined) =>
    ({ find: () => ({ data: { headers } }) });

  it('heading exists (slug-matched) → true', () => {
    expect(makeResolveMkdnHeader(() => cdxWith(['Real Sec']))('note', 'real-sec')).toBe(true);
  });

  it('heading absent → false (the two-anchor split renders)', () => {
    expect(makeResolveMkdnHeader(() => cdxWith(['Real Sec']))('note', 'missing')).toBe(false);
  });

  it('no node → undefined (no index truth — never guess)', () => {
    expect(makeResolveMkdnHeader(() => ({ find: () => null }))('missing', 'any')).toBeUndefined();
  });

  it('no caudex yet → undefined', () => {
    expect(makeResolveMkdnHeader(() => null)('note', 'any')).toBeUndefined();
  });

});
