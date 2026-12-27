/**
 * tool entries for specs that consume the registry's derived fields (view hotkeys,
 * per-view hover toggles) without importing register.ts and its Svelte components.
 * Shaped like the built-in views; register.spec.ts pins the real registry itself
 */
import type { Tool } from '$lib/gui/tools/tool-contract';

function tool(id: string, title: string, extra: { viewHotkey?: boolean; hover?: 'on' | 'off' }): Tool {
  return { id, title, tag: `${id.toLowerCase()}-view`, icon: '', viewHotkey: extra.viewHotkey, hover: extra.hover };
}

export const VIEW_TOOLS: Tool[] = [
  tool('Editor',       'Editor',          { viewHotkey: true, hover: 'on' }),
  tool('FileTree',     'File Tree',       { viewHotkey: true, hover: 'off' }),
  tool('Graph',        'Graph',           { viewHotkey: true, hover: 'on' }),
  tool('Search',       'Search Files',    { viewHotkey: true }),
  tool('Outline',      'Outline',         { viewHotkey: true }),
  tool('Tags',         'Tags',            { viewHotkey: true }),
  tool('Knowtree',      'Knowledge Tree',   { viewHotkey: true, hover: 'off' }),
  tool('ContextFore',  'Context (Fore)',  { viewHotkey: true, hover: 'on' }),
  tool('ContextBack',  'Context (Back)',  { viewHotkey: true, hover: 'on' }),
  tool('ContextPhase', 'Context (Phase)', { viewHotkey: true, hover: 'on' }),
  tool('Media',        'Media',           {}),
];
