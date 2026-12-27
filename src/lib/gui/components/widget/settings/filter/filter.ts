/**
 * settings sidebar filter — the case-insensitive matching behind SettingsModal's
 * "type to narrow the tab list" box, extracted so the label / keyword / section-rollup
 * logic is pure and testable. Each tab carries `keywords` (the setting terms it holds)
 * so the filter narrows by any setting, not just the tab name
 */

/** the filter-relevant fields of a settings tab (real tab objects satisfy this) */
export interface FilterTab {
  label: string;
  keywords: string;
}

/** case-insensitive substring match; an empty (or whitespace-only) query matches all */
export function matchesFilter(label: string, query: string): boolean {
  const q: string = query.trim().toLowerCase();
  return q === '' || label.toLowerCase().includes(q);
}

/** a tab matches on its label OR any of its setting keywords */
export function tabMatchesFilter(tab: FilterTab, query: string): boolean {
  return matchesFilter(tab.label, query) || matchesFilter(tab.keywords, query);
}

/**
 * a section stays visible when its own name matches, when its summary keywords match
 * (routing the filter to the section's overview), or when ANY child tab matches
 */
export function sectionHasMatch(sectionLabel: string, summaryKeywords: string, tabs: FilterTab[], query: string): boolean {
  return matchesFilter(sectionLabel, query)
      || matchesFilter(summaryKeywords, query)
      || tabs.some((t: FilterTab) => tabMatchesFilter(t, query));
}
