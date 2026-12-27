// @vitest-environment node
// pure node fs spec: jsdom rewrites import.meta.url to a non-file URL
import { describe, it, expect } from 'vitest';
// plain .mjs generator internals (shared with the filter/gen.mjs script)
import { buildSettingsText, buildToolSettingsText, PAGE_TO_TAB } from '$lib/gui/components/widget/settings/filter/gen.mjs';
import { SETTINGS_PAGE_TEXT, SETTINGS_TOOL_TEXT } from '$lib/gui/components/widget/settings/filter/index.gen';

/**
 * the committed filter/index.gen.ts is a GENERATED artifact over the
 * pages/SettingsPage*.svelte sources and the tools' settings pages. This spec
 * rebuilds the index from those sources through the generator's own build
 * functions (single source: the spec cannot drift from gen.mjs) and pins the
 * committed file to it, so a settings-page edit without a regen fails loudly
 * here instead of silently shipping a stale search index
 */

/**
 * resolve pages/ relative to this spec file, not cwd, so it runs from anywhere
 * (URL.pathname over node:url fileURLToPath: svelte-check's program lacks @types/node)
 */
const pagesDir: string = decodeURIComponent(
  new URL('../../../../../../../lib/gui/components/widget/settings/pages', import.meta.url).pathname,
);

/** gui/tools, where each tool's settings page lives beside its view */
const toolsDir: string = decodeURIComponent(
  new URL('../../../../../../../lib/gui/tools', import.meta.url).pathname,
);

describe('settings filter generated index', () => {

  it('covers every tab mapped by the generator', () => {
    const fresh: Record<string, string> = buildSettingsText(pagesDir);
    const expectedTabs: string[] = [...new Set(Object.values(PAGE_TO_TAB))].sort();
    expect(Object.keys(fresh).sort()).toEqual(expectedTabs);
  });

  it('matches the committed index.gen.ts (freshness)', () => {
    const fresh: Record<string, string> = buildSettingsText(pagesDir);
    expect(
      SETTINGS_PAGE_TEXT,
      'settings-text index is stale: run `yarn gen:settings` and commit `filter/index.gen.ts`',
    ).toEqual(fresh);
  });

  it('matches the committed tool page text in index.gen.ts (freshness)', () => {
    const fresh: Record<string, string> = buildToolSettingsText(toolsDir);
    expect(
      SETTINGS_TOOL_TEXT,
      'settings-text index is stale: run `yarn gen:settings` and commit `filter/index.gen.ts`',
    ).toEqual(fresh);
  });

});
