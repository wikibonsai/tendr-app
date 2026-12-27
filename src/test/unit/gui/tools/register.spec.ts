/**
 * tests for registerBuiltinTools: the registry is the one owner of each tool's id,
 * title, view hotkey, per-view hover default, and zen flag. Hotkeys, hover gates, and the
 * settings modal derive from these fields, so a tool rename touches only register.ts
 */
import { describe, it, expect } from 'vitest';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import { registerBuiltinTools } from '$lib/gui/tools/register';
import { viewHotkeys } from '$lib/gui/interact/hotkeys/store';
import type { Hotkey } from '$lib/gui/interact/hotkeys/types';

function registered(): ToolAdapter {
  const adapter: ToolAdapter = createToolAdapter();
  registerBuiltinTools(adapter);
  return adapter;
}

const VIEW_HOTKEY_TOOLS: string[] = [
  'Editor', 'FileTree', 'Graph', 'Search', 'Outline', 'Tags', 'Knowtree',
  'ContextFore', 'ContextBack', 'ContextPhase',
];

/** tool id → hover toggle default; tools absent here get no per-view toggle */
const HOVER_DEFAULTS: Record<string, 'on' | 'off'> = {
  Editor: 'on', Graph: 'on', ContextFore: 'on', ContextBack: 'on', ContextPhase: 'on',
  Knowtree: 'off', FileTree: 'off',
};

describe('registerBuiltinTools', () => {

  it('marks exactly the view tools for a view-activation hotkey', () => {
    const ids: string[] = registered().getAll().filter(t => t.viewHotkey).map(t => t.id);
    expect(ids.sort()).toEqual([...VIEW_HOTKEY_TOOLS].sort());
  });

  it('tools without a view (Media, DailyNote, Jot) get no view hotkey', () => {
    const adapter: ToolAdapter = registered();
    for (const id of ['Media', 'DailyNote', 'Jot']) {
      expect(adapter.get(id)?.viewHotkey).toBeFalsy();
    }
  });

  it('carries each hover-toggle default on the tool entry', () => {
    const hover: Record<string, string> = {};
    for (const t of registered().getAll()) {
      if (t.hover) hover[t.id] = t.hover;
    }
    expect(hover).toEqual(HOVER_DEFAULTS);
  });

  it('marks exactly the tools zen can host fullscreen', () => {
    const ids: string[] = registered().getAll().filter(t => t.zen).map(t => t.id);
    expect(ids.sort()).toEqual(['Editor', 'Graph']);
  });

  it('view hotkeys derive from the registry: id from the tool id, label from the title', () => {
    const bindings: Hotkey[] = viewHotkeys(registered().getAll());
    expect(bindings.map(b => b.id).sort()).toEqual(VIEW_HOTKEY_TOOLS.map(id => `global.view${id}`).sort());
    expect(bindings.find(b => b.tool === 'Search')?.label).toBe('Search Files');
    expect(bindings.find(b => b.tool === 'ContextPhase')?.label).toBe('Context (Phase)');
  });

});
