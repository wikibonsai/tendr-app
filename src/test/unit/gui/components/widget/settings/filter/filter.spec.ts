/**
 * tests for the settings sidebar filter — the case-insensitive matching behind the
 * "type to narrow the tab list" box in SettingsModal, kept apart so the label/keyword/
 * section-rollup logic is testable without the component
 */
import { describe, it, expect } from 'vitest';
import { matchesFilter, tabMatchesFilter, sectionHasMatch, type FilterTab } from '$lib/gui/components/widget/settings/filter/filter';

const TABS: FilterTab[] = [
  { label: 'Vault', keywords: 'vault name folder path location' },
  { label: 'Links', keywords: 'wikilink url click hover preview' },
];

describe('matchesFilter', () => {

  it('matches everything on an empty (or whitespace-only) query', () => {
    expect(matchesFilter('Vault', '')).toBe(true);
    expect(matchesFilter('Vault', '   ')).toBe(true);
  });

  it('matches a case-insensitive substring of the label', () => {
    expect(matchesFilter('Appearance', 'pear')).toBe(true);
    expect(matchesFilter('Appearance', 'PEAR')).toBe(true);
  });

  it('trims the query before comparing', () => {
    expect(matchesFilter('Hotkeys', '  hot ')).toBe(true);
  });

  it('does not match an unrelated query', () => {
    expect(matchesFilter('Vault', 'graph')).toBe(false);
  });

});

describe('tabMatchesFilter', () => {

  it('matches on the tab label', () => {
    expect(tabMatchesFilter(TABS[0], 'vau')).toBe(true);
  });

  it('matches on any of the tab keywords (a setting inside the tab)', () => {
    expect(tabMatchesFilter(TABS[1], 'hover')).toBe(true);   // Links tab, via keyword
  });

  it('does not match when neither label nor keywords contain the query', () => {
    expect(tabMatchesFilter(TABS[0], 'theme')).toBe(false);
  });

});

describe('sectionHasMatch', () => {

  it('stays visible when the section name matches', () => {
    expect(sectionHasMatch('General', 'garden config root', TABS, 'gener')).toBe(true);
  });

  it('stays visible when a summary keyword matches (routes the filter to the section)', () => {
    expect(sectionHasMatch('General', 'garden config root sync', TABS, 'sync')).toBe(true);
  });

  it('stays visible when ANY child tab matches (by label or keyword)', () => {
    expect(sectionHasMatch('General', '', TABS, 'wikilink')).toBe(true);   // Links tab keyword
  });

  it('is hidden when nothing — name, summary, or any child — matches', () => {
    expect(sectionHasMatch('General', 'garden config', TABS, 'zzz')).toBe(false);
  });

  it('an empty query keeps the section visible', () => {
    expect(sectionHasMatch('General', '', TABS, '')).toBe(true);
  });

});
