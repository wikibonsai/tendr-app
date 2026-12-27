import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { mount, unmount } from 'svelte';
import { writable } from 'svelte/store';

import ContextReadHarness from './fixtures/ContextReadHarness.svelte';
import { CTX, getConfigDraft, getSettings } from '$lib/gui/context';

const COMPONENTS: Record<string, string> = import.meta.glob('/src/lib/gui/**/*.svelte', { query: '?raw', import: 'default', eager: true });
const CONTEXT: Record<string, string> = import.meta.glob('/src/lib/gui/context.ts', { query: '?raw', import: 'default', eager: true });

const GETTERS: Set<string> = new Set(
  [...CONTEXT['/src/lib/gui/context.ts'].matchAll(/export const (get\w+) = /g)].map((m): string => m[1]),
);

/** every context getter called inside a function: those run after init, where getContext throws */
function lateCalls(source: string): string[] {
  const found: string[] = [];
  const sf: ts.SourceFile = ts.createSourceFile('c.ts', source, ts.ScriptTarget.Latest, true);
  const walk = (node: ts.Node, inFn: boolean): void => {
    if (inFn && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && GETTERS.has(node.expression.text)) {
      found.push(node.expression.text);
    }
    ts.forEachChild(node, (child: ts.Node): void => walk(child, inFn || ts.isFunctionLike(node)));
  };
  walk(sf, false);
  return found;
}

describe('context getters run at component init', () => {

  it('finds the getters', () => {
    expect(GETTERS.has('getSynth')).toBe(true);
  });

  it('flags a getter inside a handler, not one at the top level', () => {
    expect(lateCalls('const a = getSynth(); function f() { return getSynth(); }')).toEqual(['getSynth']);
    expect(lateCalls('const a = make({ read: getSynth().cmd.read });')).toEqual([]);
  });

  it('no component calls one from a function', () => {
    expect(Object.keys(COMPONENTS)).toContain('/src/lib/gui/tools/tree/know/Knowtree.svelte');
    expect(Object.keys(COMPONENTS)).toContain('/src/lib/gui/tools/tree/file/FileTree.svelte');
    const bad: string[] = Object.entries(COMPONENTS).flatMap(([path, source]: [string, string]): string[] => {
      const scripts: string = [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m): string => m[1]).join('\n');
      return lateCalls(scripts).map((name: string): string => `${path}: ${name}`);
    });
    expect(bad).toEqual([]);
  });

});

describe('context getters name a missing entry', () => {

  /** mount the harness with this context and return what the getter gave */
  function readIn(context: Map<string, unknown>, read: () => unknown): unknown {
    let got: unknown = undefined;
    const target: HTMLDivElement = document.createElement('div');
    const instance = mount(ContextReadHarness, { target, context, props: { read, onread: (entry: unknown): void => { got = entry; } } });
    void unmount(instance);
    return got;
  }

  it('a registered entry comes back as is', () => {
    const settings: unknown = writable({ path: '/vault' });
    expect(readIn(new Map([[CTX.SETTINGS, settings]]), getSettings)).toBe(settings);
  });

  it('a missing entry throws, naming it and what registers it', () => {
    expect(() => readIn(new Map(), getSettings)).toThrow('context "settings" is missing: initApp registers it');
  });

  it('the config draft names the settings modal as its registrar', () => {
    expect(() => readIn(new Map(), getConfigDraft)).toThrow('context "configDraft" is missing: SettingsModal registers it');
  });

});
