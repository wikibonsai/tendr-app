import { describe, it, expect } from 'vitest';
// plain .mjs helper (shared with the filter/gen.mjs script)
import { extractSettingsText } from '$lib/gui/components/widget/settings/filter/extract.mjs';

/**
 * the settings full-text filter matches against TEXT EXTRACTED FROM THE PAGE
 * SOURCES (generated at predev/prebuild — the gen:starters derivables pattern), so
 * the searchable index can't rot like hand-curated keyword strings. This pins
 * the extraction: visible text + labeling attributes in, code/markup/expressions out
 */
describe('extractSettingsText', () => {

  it('keeps element text, lowercased and whitespace-collapsed', () => {
    expect(extractSettingsText('<h3 class="subhead">Confirmations</h3>\n'
                             + '<p>Master   switch</p>'))
      .toBe('confirmations master switch');
  });

  it('strips script and style blocks entirely', () => {
    const src = '<script lang="ts">const secretIdentifier = 1;</script><p>visible</p><style>.hidden { color: red; }</style>';
    const out = extractSettingsText(src);
    expect(out).toContain('visible');
    expect(out).not.toContain('secretidentifier');
    expect(out).not.toContain('color');
  });

  it('harvests labeling attribute values (placeholder / title / aria-label / label)', () => {
    const src = '<input placeholder="Filter settings…" title="the filter" aria-label="Filter" />';
    const out = extractSettingsText(src);
    expect(out).toContain('filter settings');
    expect(out).toContain('the filter');
  });

  it('drops svelte expressions and control-flow tags', () => {
    const src = '{#if draft.confirmsEnabled}<span>Ask for confirmation</span>{:else}<span>silenced</span>{/if} {label}';
    const out = extractSettingsText(src);
    expect(out).toContain('ask for confirmation');
    expect(out).toContain('silenced');
    expect(out).not.toContain('draft.confirmsenabled');
    expect(out).not.toContain('{');
  });

  it('drops nested / multiline expressions (inline handlers) without leaving brace litter', () => {
    // a svelte source snippet, so a real multi-line literal reads as the source does
    // wb:string-as-in-file keep 62ee44b9
    const src = `<input type="checkbox"
  onchange={(e) => { draft.autoOpen = e.currentTarget.checked; }} />
<span>auto-open created files</span>`;
    const out = extractSettingsText(src);
    expect(out).toContain('auto-open created files');
    expect(out).not.toContain('}');
    expect(out).not.toContain('=>');
    expect(out).not.toContain('draft');
  });

  it('drops html comments and entities', () => {
    const out = extractSettingsText('<!-- hidden note --><span>dotfiles &amp; things</span>');
    expect(out).not.toContain('hidden note');
    expect(out).toContain('dotfiles');
    expect(out).toContain('things');
  });

});
