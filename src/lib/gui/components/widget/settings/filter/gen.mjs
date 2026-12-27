// Generate index.gen.ts, the settings filter's full-text index, extracted from
// the SettingsPage*.svelte sources and from each tool's settings page
// (derivables-as-generators: derive the index, never hand-curate it). Runs at
// predev/prebuild alongside gen:starters; re-run by hand after editing a settings
// page:
//   node src/lib/gui/components/widget/settings/filter/gen.mjs
//
// Dynamic page content (confirm-type labels, hotkey binding labels) is NOT in
// the sources; SettingsModal unions those in at runtime.

// node-only script; svelte-check's program has no @types/node (node:fs/process would
// false-error), and vitest + gen:settings exercise it.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { extractSettingsText } from './extract.mjs';

// page component → the SettingsModal tab id its text belongs to.
// SettingsPageTool is the generic per-tool shell (no tab of its own): skipped.
/** @type {Record<string, string>} */
export const PAGE_TO_TAB = {
  'SettingsPageGeneral.svelte': 'general',
  'SettingsPageVault.svelte': 'vault',
  'SettingsPageMultiplex.svelte': 'multiplex',
  'SettingsPageFiles.svelte': 'files',
  'SettingsPageLinks.svelte': 'links',
  'SettingsPageSearch.svelte': 'search',
  'SettingsPageAppearance.svelte': 'appearance',
  'SettingsPageHotkeys.svelte': 'hotkeys',
  'SettingsPageTools.svelte': 'tools',
};

// tool id → the settings page it registers as settingsComponent (tools/register.ts),
// relative to gui/tools. Its text lands in the index keyed by tool id, so a tool's
// sidebar tab matches on any text of its page; the index-tools spec pins this
// table to the registry.
/** @type {Record<string, string>} */
export const TOOL_TO_PAGE = {
  Editor: 'editor/EditorSettings.svelte',
  FileTree: 'tree/file/FileTreeSettings.svelte',
  Knowtree: 'tree/know/KnowtreeSettings.svelte',
  DailyNote: 'daily/DailyNoteSettings.svelte',
  Jot: 'jot/JotSettings.svelte',
};

// pure build: tab id → extracted page text (the index-fresh spec rebuilds
// through this same function, so the spec cannot drift from the generator)
/** @param {string} pagesDir @returns {Record<string, string>} */
export function buildSettingsText(pagesDir) {
  /** @type {Record<string, string>} */
  const byTab = {};
  for (const file of readdirSync(pagesDir).sort()) {
    const tab = PAGE_TO_TAB[file];
    if (!tab) continue;
    byTab[tab] = extractSettingsText(readFileSync(join(pagesDir, file), 'utf8'));
  }
  return byTab;
}

// pure build: tool id → extracted page text (a moved page fails the read loudly)
/** @param {string} toolsDir @returns {Record<string, string>} */
export function buildToolSettingsText(toolsDir) {
  /** @type {Record<string, string>} */
  const byTool = {};
  for (const [tool, file] of Object.entries(TOOL_TO_PAGE)) {
    byTool[tool] = extractSettingsText(readFileSync(join(toolsDir, file), 'utf8'));
  }
  return byTool;
}

// one `"key": "text",` line per entry, for the generated record literal
/** @param {Record<string, string>} byKey @returns {string} */
function recordLines(byKey) {
  return Object.entries(byKey)
               .map(([key, text]) => `  ${JSON.stringify(key)}: ${JSON.stringify(text)},`)
               .join('\n');
}

// write path: runs only when invoked as a script (the spec imports this module)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = dirname(fileURLToPath(import.meta.url));
  const byTab = buildSettingsText(join(dir, '..', 'pages'));
  const byTool = buildToolSettingsText(join(dir, '..', '..', '..', '..', 'tools'));

  const out = '// GENERATED from pages/SettingsPage*.svelte and the tools\' *Settings.svelte pages\n'
            + '// by filter/gen.mjs. DO NOT EDIT BY HAND (regenerate: yarn gen:settings).\n'
            + '// The filter matches against this text so it narrows by ANY setting text, not\n'
            + '// just tab names.\n'
            + '\n'
            + '// full text of each general settings page, keyed by tab id\n'
            + 'export const SETTINGS_PAGE_TEXT: Record<string, string> = {\n'
            + `${recordLines(byTab)}\n`
            + '};\n'
            + '\n'
            + '// full text of each tool\'s settings page, keyed by tool id\n'
            + 'export const SETTINGS_TOOL_TEXT: Record<string, string> = {\n'
            + `${recordLines(byTool)}\n`
            + '};\n';

  writeFileSync(join(dir, 'index.gen.ts'), out);
  const pages = Object.keys(byTab).length;
  const toolPages = Object.keys(byTool).length;
  console.log(`gen:settings: wrote filter/index.gen.ts (${pages} pages, ${toolPages} tool pages)`);
}
