import { describe, it, expect, beforeEach } from 'vitest';
import { createToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';

function mockTool(overrides: Partial<Tool> = {}): Tool {
  return {
    id: 'test-tool',
    title: 'Test Tool',
    tag: 'test-tool-view',
    icon: '<svg></svg>',
    ...overrides,
  };
}

describe('ToolAdapter', () => {

  let adapter: ReturnType<typeof createToolAdapter>;

  beforeEach(() => {
    adapter = createToolAdapter();
  });

  it('registers and retrieves a tool', () => {
    const tool = mockTool();
    adapter.register(tool);
    expect(adapter.get('test-tool')).toBe(tool);
  });

  it('returns undefined for unknown tool', () => {
    expect(adapter.get('nope')).toBeUndefined();
  });

  it('lists all registered tools', () => {
    adapter.register(mockTool({ id: 'a', title: 'A', tag: 'a-view' }));
    adapter.register(mockTool({ id: 'b', title: 'B', tag: 'b-view' }));
    expect(adapter.getAll()).toHaveLength(2);
  });

  it('getSettingsPanels returns only enabled tools with a settingsComponent', () => {
    const panel = (() => {}) as unknown as Tool['settingsComponent'];
    adapter.register(mockTool({ id: 'with-settings', settingsComponent: panel }));
    adapter.register(mockTool({ id: 'no-settings' }));                                  // no panel
    adapter.register(mockTool({ id: 'disabled', settingsComponent: panel, enabled: false }));
    expect(adapter.getSettingsPanels().map(t => t.id)).toEqual(['with-settings']);
  });

  it('unregisters a tool', () => {
    adapter.register(mockTool());
    adapter.unregister('test-tool');
    expect(adapter.get('test-tool')).toBeUndefined();
  });

  it('handles tool with data: true', () => {
    adapter.register(mockTool({ data: true }));
    const tool = adapter.get('test-tool');
    expect(tool?.data).toBe(true);
  });

  it('resolveComponent returns the eager component, null for a not-yet-loaded lazy tool', () => {
    const eager = (() => {}) as unknown as Tool['component'];
    adapter.register(mockTool({ id: 'eager', component: eager }));
    adapter.register(mockTool({ id: 'lazy', componentLoader: async () => ({ default: (() => {}) as any }) }));
    expect(adapter.resolveComponent('eager')).toBe(eager);
    expect(adapter.resolveComponent('lazy')).toBeNull();   // lazy, not loaded yet
  });

  it('loadComponent resolves + caches a lazy component and dedupes concurrent loads', async () => {
    let calls = 0;
    const lazyComp = (() => {}) as any;
    adapter.register(mockTool({ id: 'lazy', componentLoader: async () => { calls++; return { default: lazyComp }; } }));
    // two concurrent loads → the module is imported ONCE
    const [a, b] = await Promise.all([adapter.loadComponent('lazy'), adapter.loadComponent('lazy')]);
    expect(a).toBe(lazyComp);
    expect(b).toBe(lazyComp);
    expect(calls).toBe(1);
    // now cached: resolveComponent returns it synchronously, loadComponent doesn't re-import
    expect(adapter.resolveComponent('lazy')).toBe(lazyComp);
    expect(await adapter.loadComponent('lazy')).toBe(lazyComp);
    expect(calls).toBe(1);
  });

  it('loadComponent returns the eager component when one is set', async () => {
    const eager = (() => {}) as any;
    adapter.register(mockTool({ id: 'eager', component: eager }));
    expect(await adapter.loadComponent('eager')).toBe(eager);
  });

  it('unregister clears a cached lazy component', async () => {
    let calls = 0;
    adapter.register(mockTool({ id: 'lazy', componentLoader: async () => { calls++; return { default: (() => {}) as any }; } }));
    await adapter.loadComponent('lazy');
    expect(calls).toBe(1);
    adapter.unregister('lazy');
    expect(adapter.resolveComponent('lazy')).toBeNull();
  });

  it('setEnabled flips tool.enabled and bumps revision only on a real change', () => {
    adapter.register(mockTool({ id: 't' }));   // enabled undefined = enabled
    const seen: number[] = [];
    const unsub = adapter.revision.subscribe(v => seen.push(v));
    const start = seen[seen.length - 1];       // subscribe fires immediately

    adapter.setEnabled('t', false);
    expect(adapter.get('t')?.enabled).toBe(false);
    expect(seen[seen.length - 1]).toBeGreaterThan(start);   // bumped

    const afterChange = seen.length;
    adapter.setEnabled('t', false);            // no-op (same value)
    expect(seen.length).toBe(afterChange);     // not bumped

    adapter.setEnabled('t', true);             // real change back
    expect(seen.length).toBeGreaterThan(afterChange);
    unsub();
  });

  it('a FAILED lazy load is retryable — pending clears, next load re-imports', async () => {
    const adapter = createToolAdapter();
    let calls = 0;
    adapter.register(mockTool({
      id: 'flaky',
      componentLoader: async () => {
        calls++;
        if (calls === 1) throw new Error('chunk 404 (mid-session re-optimize)');
        return { default: (() => {}) as any };
      },
    }));
    await expect(adapter.loadComponent('flaky')).rejects.toThrow('chunk 404');
    // the failure must NOT poison the cache: a retry re-invokes the loader
    await expect(adapter.loadComponent('flaky')).resolves.toBeTruthy();
    expect(calls).toBe(2);
  });

});
