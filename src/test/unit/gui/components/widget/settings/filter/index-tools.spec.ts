/**
 * the settings filter's generated index carries the text of every tool settings
 * page: one entry per tool that registers a settingsComponent, keyed by tool id.
 * This pins the index to the tool registry so a new tool page cannot fall out of
 * search (and a removed tool cannot linger in it)
 */
import { describe, it, expect } from 'vitest';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import { registerBuiltinTools } from '$lib/gui/tools/register';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { SETTINGS_TOOL_TEXT } from '$lib/gui/components/widget/settings/filter/index.gen';

describe('settings filter generated index: tool pages', () => {

  it('indexes exactly the tools that register a settings page', () => {
    const adapter: ToolAdapter = createToolAdapter();
    registerBuiltinTools(adapter);
    const withPage: Tool[] = adapter.getAll().filter((t: Tool): boolean => !!t.settingsComponent);
    const indexed: string[] = Object.keys(SETTINGS_TOOL_TEXT).sort();
    expect(
      indexed,
      'TOOL_TO_PAGE in filter/gen.mjs lists each tool with a settingsComponent; then run `yarn gen:settings`',
    ).toEqual(withPage.map((t: Tool): string => t.id).sort());
  });

  it('a tool without a settings page has no entry', () => {
    expect(SETTINGS_TOOL_TEXT['Graph']).toBeUndefined();
  });

});
