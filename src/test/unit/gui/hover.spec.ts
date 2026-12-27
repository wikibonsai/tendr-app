/**
 * tests for the shared hover service's per-view gating.
 *
 * The service reads its gates from the settings store: the Wikilinks master
 * (`wikilinks.hoverPreview`) turns the whole mechanism on/off; a per-view gate
 * (`views.hover[toolId]`, else the tool's own default) suppresses previews for a single
 * surface whose tool declares `hover`. show() takes the caller's toolId and honors both:
 * global off, or that view off, means no preview. A settings change that closes the
 * showing view's gate retracts its preview
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import { createHoverService, type HoverCaudex, type HoverService, type HoverState, hoverViewGate } from '$lib/gui/interact/hover';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { VIEW_TOOLS } from './tools/fixtures/view-tools';

/** minimal caudex: every name resolves to a real (live) file with content */
const caudex: HoverCaudex = {
  describeRef: (f: string) => ({
    name: f, state: 'live' as const, type: undefined, uri: `uri:${f}`, title: null, creatable: false,
  }),
  fileContents: (): Record<string, string> => ({ 'uri:foo': '# Foo' }),
};

function toolById(id: string): Tool {
  const t: Tool | undefined = VIEW_TOOLS.find(v => v.id === id);
  if (!t) throw new Error(`fixture has no tool '${id}'`);
  return t;
}

/** the registered tools the service looks up: the fixture views, or none */
function lookup(tools: readonly Tool[]): (id: string) => Tool | undefined {
  return (id: string): Tool | undefined => tools.find((t: Tool): boolean => t.id === id);
}

interface HoverRig {
  hover: HoverService;
  settings: Writable<Settings>;
}

function rig(s: Settings, tools: readonly Tool[] = VIEW_TOOLS): HoverRig {
  const settings: Writable<Settings> = writable(s);
  return { hover: createHoverService({ caudex, settings, tool: lookup(tools) }), settings };
}

/** whether a preview shows on this view under these settings */
function shows(s: Settings, toolId?: string, tools: readonly Tool[] = VIEW_TOOLS): boolean {
  const { hover } = rig(s, tools);
  hover.show('foo', 10, 20, toolId);
  vi.advanceTimersByTime(300);
  return get(hover).visible;
}

// both views' gates open: Knowtree's own default is off
const OPEN: Settings = { views: { hover: { Knowtree: true } } } as unknown as Settings;
const KNOWTREE_OFF: Settings = { views: { hover: { Knowtree: false } } } as unknown as Settings;

// show() debounces by SHOW_DELAY (300ms); fake timers flush it deterministically.
describe('hover service — per-view gating', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows a preview when no view is gated', () => {
    const { hover } = rig(OPEN);
    hover.show('foo', 10, 20, 'Knowtree');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
  });

  it('suppresses a preview for a view toggled off', () => {
    const { hover } = rig(KNOWTREE_OFF);
    hover.show('foo', 10, 20, 'Knowtree');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(false);
  });

  it('leaves other views showing when one is gated off', () => {
    const { hover } = rig(KNOWTREE_OFF);
    hover.show('foo', 10, 20, 'Editor');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
  });

  it('re-enabling a view restores its previews', () => {
    const { hover, settings } = rig(KNOWTREE_OFF);
    settings.set(OPEN);
    hover.show('foo', 10, 20, 'Knowtree');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
  });

  it('global master overrides an enabled view', () => {
    const { hover } = rig({ ...OPEN, wikilinks: { hoverPreview: false } } as Settings);
    hover.show('foo', 10, 20, 'Knowtree');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(false);
  });

  it('untagged callers (no toolId) are unaffected by per-view gates', () => {
    const { hover } = rig(KNOWTREE_OFF);
    hover.show('foo', 10, 20);
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
  });

  it('gating a view while its preview is up hides it', () => {
    const { hover, settings } = rig(OPEN);
    hover.show('foo', 10, 20, 'Knowtree');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
    settings.set(KNOWTREE_OFF);
    expect(get(hover).visible).toBe(false);
  });

});

describe('hover service — follows the settings store with no caller', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a settings change that turns the master off retracts the showing preview', () => {
    const { hover, settings } = rig({} as Settings);
    const seen: boolean[] = [];
    const stop = hover.subscribe((s: HoverState): void => { seen.push(s.visible); });   // the host's view
    hover.show('foo', 10, 20, 'Editor');
    vi.advanceTimersByTime(300);
    settings.set({ wikilinks: { hoverPreview: false } } as Settings);
    expect(seen).toEqual([false, true, false]);
    stop();
  });

  it('a settings change that gates another view off leaves the showing preview', () => {
    const { hover, settings } = rig(OPEN);
    const stop = hover.subscribe((): void => {});
    hover.show('foo', 10, 20, 'Editor');
    vi.advanceTimersByTime(300);
    settings.set(KNOWTREE_OFF);
    expect(get(hover).visible).toBe(true);
    stop();
  });

  it('turning the master off mid-debounce cancels the pending show', () => {
    const describeRef = vi.fn(caudex.describeRef);
    const settings: Writable<Settings> = writable({} as Settings);
    const hover: HoverService = createHoverService({ caudex: { ...caudex, describeRef }, settings, tool: lookup(VIEW_TOOLS) });
    const stop = hover.subscribe((): void => {});
    hover.show('foo', 10, 20, 'Editor');
    settings.set({ wikilinks: { hoverPreview: false } } as Settings);
    vi.advanceTimersByTime(300);
    expect(describeRef).not.toHaveBeenCalled();
    expect(get(hover).visible).toBe(false);
    stop();
  });

  it('a gate reopened in settings applies to the next show', () => {
    const { hover, settings } = rig({ wikilinks: { hoverPreview: false } } as Settings);
    hover.show('foo', 10, 20, 'Editor');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(false);
    settings.set({} as Settings);
    hover.show('foo', 10, 20, 'Editor');
    vi.advanceTimersByTime(300);
    expect(get(hover).visible).toBe(true);
  });

});

describe('hoverViewGate — a view toggle reads its saved override, else the tool default', () => {

  it('the default comes from the tool entry: off for tree/file navigation, on for content', () => {
    expect(hoverViewGate({} as Settings, toolById('Knowtree'))).toBe(false);
    expect(hoverViewGate({} as Settings, toolById('FileTree'))).toBe(false);
    expect(hoverViewGate({} as Settings, toolById('Editor'))).toBe(true);
    expect(hoverViewGate({} as Settings, toolById('ContextFore'))).toBe(true);
    expect(hoverViewGate({} as Settings, toolById('Graph'))).toBe(true);
  });

  it('a saved per-view value beats the default in both directions', () => {
    const s: Settings = { views: { hover: { Knowtree: true, Editor: false } } } as unknown as Settings;
    expect(hoverViewGate(s, toolById('Knowtree'))).toBe(true);
    expect(hoverViewGate(s, toolById('Editor'))).toBe(false);
  });

});

describe('hover gates read from settings (global master + per-view gates)', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('defaults: preview ON, every hover tool at its own default', () => {
    expect(shows({} as Settings)).toBe(true);
    const hoverTools: Tool[] = VIEW_TOOLS.filter((t: Tool): boolean => t.hover !== undefined);
    const views: [string, boolean][] = hoverTools.map((t: Tool): [string, boolean] => [t.id, shows({} as Settings, t.id)]);
    expect(views).toEqual([
      ['Editor', true], ['FileTree', false], ['Graph', true], ['Knowtree', false],
      ['ContextFore', true], ['ContextBack', true], ['ContextPhase', true],
    ]);
  });

  it('tools without a hover field get no gate (Tags, Search, Media stay ungated)', () => {
    const allOff: Settings = { views: { hover: { Tags: false, Search: false, Outline: false, Media: false } } } as unknown as Settings;
    for (const id of ['Tags', 'Search', 'Outline', 'Media']) expect(shows(allOff, id)).toBe(true);
  });

  it('explicit OFF toggles flow through (global master)', () => {
    expect(shows({ wikilinks: { hoverPreview: false } } as Settings)).toBe(false);
    expect(shows({ wikilinks: { hoverPreview: false } } as Settings, 'Editor')).toBe(false);
  });

  it('a per-view override beats the view default', () => {
    expect(shows({ views: { hover: { Editor: false } } } as unknown as Settings, 'Editor')).toBe(false);
  });

  it('an empty tool list applies the master and no per-view gates', () => {
    expect(shows({} as Settings, undefined, [])).toBe(true);
    expect(shows({ views: { hover: { Editor: false } } } as unknown as Settings, 'Editor', [])).toBe(true);
  });

});
