/**
 * tests for previewLinkFname — recovering the wikilink target from a rendered
 * preview anchor. The slug must round-trip EXACTLY (markdownit-setup emits the
 * verbatim fname as the href path): un-kebabing it (`.replace(/-/g, ' ')`) would
 * manufacture nonexistent names for vaults with kebab-case filenames, so clicks
 * would create instead of open and hover would resolve to a zombie
 */
import { describe, it, expect } from 'vitest';
import { previewLinkFname, previewLinkRef, type PreviewLinkEl } from '$lib/gui/wikilink';

function el(attrs: Record<string, string>, text: string = ''): PreviewLinkEl {
  return {
    getAttribute: (name: string): string | null => attrs[name] ?? null,
    textContent: text,
  };
}

describe('previewLinkFname', () => {

  it('prefers an explicit data-wiki-fname (attrbox wiki values)', () => {
    expect(previewLinkFname(el({ 'data-wiki-fname': 'garden-plan', 'data-href': '/other' })))
      .toBe('garden-plan');
  });

  it('recovers a kebab-case fname from data-href EXACTLY (no un-kebab)', () => {
    // the regression: 'garden-plan' must NOT become 'garden plan'
    expect(previewLinkFname(el({ 'data-href': '/garden-plan' }, 'Garden Plan')))
      .toBe('garden-plan');
  });

  it('recovers a spacey fname from data-href exactly too', () => {
    expect(previewLinkFname(el({ 'data-href': '/my note' }, 'My Note')))
      .toBe('my note');
  });

  it('recovers a MEDIA fname from a Tauri asset data-href (scheme → decoded basename)', () => {
    // the regression: media links carry the converted asset URL as data-href
    // (the one resolver serves embeds' <img src> too) — hovering showed
    // "click to create: asset://localhost/..." instead of the file's name
    expect(previewLinkFname(el({ 'data-href': 'asset://localhost/%2FUsers%2Fme%2Fvault%2F_media%2Fhow-to-read-a-book.pdf' })))
      .toBe('how-to-read-a-book.pdf');
  });

  it('handles an unencoded asset path and spacey media names', () => {
    expect(previewLinkFname(el({ 'data-href': 'asset://localhost/Users/me/vault/media/how to read a book.epub' })))
      .toBe('how to read a book.epub');
  });

  it('a malformed percent-encoding falls through to the text sources', () => {
    expect(previewLinkFname(el({ 'data-href': 'asset://localhost/%E0%A4%A' }, '[[busted-media]]')))
      .toBe('busted-media');
  });

  it('falls back to bracketed text for zombie links (no href)', () => {
    expect(previewLinkFname(el({}, '[[some-zombie]]'))).toBe('some-zombie');
  });

  it('returns null when nothing is recoverable', () => {
    expect(previewLinkFname(el({}, 'plain text'))).toBeNull();
  });

  it('strips a #header fragment, returning the filename only', () => {
    expect(previewLinkFname(el({ 'data-href': '/the-note#section' }, 'The Note'))).toBe('the-note');
  });

});

// previewLinkRef is the header-aware sibling: it keeps the #header fragment the
// rendered anchor's href carries (marked-wikirefs appends `#${slug}`) so a preview
// click/hover can scroll to the section.
describe('previewLinkRef', () => {

  it('splits the #header fragment off the data-href', () => {
    expect(previewLinkRef(el({ 'data-href': '/the-note#section' }, 'The Note')))
      .toEqual({ filename: 'the-note', header: 'section' });
  });

  it('null header when the href carries no fragment', () => {
    expect(previewLinkRef(el({ 'data-href': '/the-note' }))).toEqual({ filename: 'the-note', header: null });
  });

  it('recovers the header from a bracketed zombie link', () => {
    expect(previewLinkRef(el({}, '[[the-note#Section]]'))).toEqual({ filename: 'the-note', header: 'Section' });
  });

  it('prefers data-wiki-fname (no fragment there)', () => {
    expect(previewLinkRef(el({ 'data-wiki-fname': 'garden-plan' }))).toEqual({ filename: 'garden-plan', header: null });
  });

  it('null when nothing is recoverable', () => {
    expect(previewLinkRef(el({}, 'plain text'))).toBeNull();
  });

  // the bracketed text parses with wikirefs.scan, so it reads the label and header the
  // way the wikirefs syntax does
  it('drops the label of a bracketed zombie link', () => {
    expect(previewLinkRef(el({}, '[[some-zombie|a label]]'))).toEqual({ filename: 'some-zombie', header: null });
  });

  it('splits header and label off a bracketed zombie link', () => {
    expect(previewLinkRef(el({}, '[[the-note#Section|a label]]'))).toEqual({ filename: 'the-note', header: 'Section' });
  });

  it('EDGE: reads the first wikiref when the text holds more than one', () => {
    expect(previewLinkRef(el({}, '[[first]] and [[second]]'))).toEqual({ filename: 'first', header: null });
  });

  it('FAILURE: empty brackets recover nothing', () => {
    expect(previewLinkRef(el({}, '[[]]'))).toBeNull();
  });

});
