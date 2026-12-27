/**
 * tests for zen-mode tool selection: the registry's zen flag decides which
 * tools `?view=` can name, and zenUrl builds the route for a tool id
 */
import { describe, it, expect } from 'vitest';
import { resolveZenView, zenUrl } from '$lib/gui/zen';
import type { Tool } from '$lib/gui/tools/tool-contract';

function tool(id: string, extra: { zen?: boolean; enabled?: boolean } = {}): Tool {
  return { id, title: id, tag: `${id.toLowerCase()}-view`, icon: '', ...extra };
}

const TOOLS: Tool[] = [
  tool('Editor', { zen: true }),
  tool('Graph', { zen: true }),
  tool('Knowtree'),
  tool('Canvas', { zen: true, enabled: false }),
];

describe('resolveZenView', () => {

  it('resolves a param naming a zen tool to that tool', () => {
    expect(resolveZenView('Graph', TOOLS).id).toBe('Graph');
    expect(resolveZenView('Editor', TOOLS).id).toBe('Editor');
  });

  it('defaults to Editor for a missing or empty param', () => {
    expect(resolveZenView(null, TOOLS).id).toBe('Editor');
    expect(resolveZenView(undefined, TOOLS).id).toBe('Editor');
    expect(resolveZenView('', TOOLS).id).toBe('Editor');
  });

  it('a tool the registry does not mark zen falls back to Editor', () => {
    expect(resolveZenView('Knowtree', TOOLS).id).toBe('Editor');
    expect(resolveZenView('NoSuchTool', TOOLS).id).toBe('Editor');
  });

  it('a disabled zen tool falls back to Editor', () => {
    expect(resolveZenView('Canvas', TOOLS).id).toBe('Editor');
  });

  it('FAILURE: a registry without a zen Editor fails loudly', () => {
    expect(() => resolveZenView(null, [tool('Graph', { zen: true })])).toThrow(/Editor/);
    expect(() => resolveZenView('Graph', [tool('Editor'), tool('Graph', { zen: true })])).toThrow(/Editor/);
    expect(() => resolveZenView(null, [tool('Editor')])).toThrow(/Editor/);
  });

});

describe('zenUrl', () => {

  it('Editor uses the bare zen route', () => {
    expect(zenUrl('Editor')).toBe('/zen');
  });

  it('any other tool carries its id as the view param', () => {
    expect(zenUrl('Graph')).toBe('/zen?view=Graph');
  });

  it('round-trips: the param zenUrl writes resolves back to the tool', () => {
    const param: string | null = new URL(zenUrl('Graph'), 'http://x').searchParams.get('view');
    expect(resolveZenView(param, TOOLS).id).toBe('Graph');
  });

});
