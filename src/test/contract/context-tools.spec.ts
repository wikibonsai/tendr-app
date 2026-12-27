/**
 * context tool switching: a click on a context tool button switches the active tool and the
 * shown view at once, and the view's data loads separately, after the click has painted. The
 * view shows a calm loading state while it loads and its error when the load fails, a stale
 * load never lands in another tool's view, and rapid switching ends on the last tool clicked.
 *
 * The rig is the real right sidebar the workspace builds: the default layout's multiplex store,
 * the real tool registry with the real context views, View.svelte with its icon strip and
 * ToolHost, and a real synth over the harness's in-mem vault. Only the context data loaders
 * are replaced, by loads the spec settles by hand, so the spec controls when data lands
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import type { Component } from 'svelte';
import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';

import { setupVault } from '../feat/harness';
import type { VaultHandle } from '../feat/harness';
import { CTX } from '$lib/gui/context';
import type { MultiplexStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { createCaudexSignals } from '$lib/gui/state/caudex';
import { createConfigSignals, createConfigStore } from '$lib/gui/state/config';
import { createHoverService } from '$lib/gui/interact/hover';
import { createSidebars } from '$lib/gui/state/sidebars';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import { createDragDropIndicator } from '$lib/gui/state';
import type { FocusItem } from '$lib/gui/state';
import { deserializeViewStates } from '$lib/gui/tools/tool-state';
import type { PhaseData, RefsData } from '$lib/gui/tools/context/context-data';
import View from '$lib/gui/multiplex/view/View.svelte';
import ContextFore from '$lib/gui/tools/context/views/ContextFore.svelte';
import ContextBack from '$lib/gui/tools/context/views/ContextBack.svelte';
import ContextPhase from '$lib/gui/tools/context/views/ContextPhase.svelte';
import HostProbe from '../unit/gui/tools/fixtures/HostProbe.svelte';
import { rigFocusItem } from '../unit/gui/fixtures/focus-item';

// the loaders, replaced by loads the spec settles

interface PendingLoad<T> {
  args: unknown[];
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

interface Loads {
  refs: PendingLoad<RefsData>[];
  unlinked: PendingLoad<string[]>[];
  phase: PendingLoad<PhaseData>[];
}

const loads: Loads = vi.hoisted((): Loads => ({ refs: [], unlinked: [], phase: [] }));

vi.mock('$lib/gui/tools/context/context-data', async (importOriginal: () => Promise<Record<string, unknown>>) => {
  const real: Record<string, unknown> = await importOriginal();
  function pending<T>(list: PendingLoad<T>[]): (...args: unknown[]) => Promise<T> {
    return (...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject): void => {
      list.push({ args, resolve, reject });
    });
  }
  return {
    ...real,
    loadRefs: pending(loads.refs),
    loadUnlinked: pending(loads.unlinked),
    loadPhase: pending(loads.phase),
  };
});

// rig

type Tab = 'Outline' | 'Tags' | 'ContextBack' | 'ContextFore' | 'ContextPhase';

/** the default right sidebar's tabs, in strip order */
const TABS: Tab[] = ['Outline', 'Tags', 'ContextBack', 'ContextFore', 'ContextPhase'];

interface Rig {
  vault: VaultHandle;
  multiplex: MultiplexStore;
  target: HTMLElement;
  /** the sidebar tab's item id */
  item: (tab: Tab) => string;
  click: (tab: Tab) => void;
  isActive: (tab: Tab) => boolean;
  /** the context view's content column for `tab`, when that view is the one shown */
  shown: (tab: Tab) => HTMLElement | null;
  names: () => string[];
  loadingCount: () => number;
  errors: () => string[];
  destroy: () => void;
}

class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const BACK: RefsData = { attrs: { cites: ['delta'] }, links: [], embeds: [] };
const FORE: RefsData = { attrs: { author: ['beta'] }, links: [], embeds: [] };
const PHASE: PhaseData = { spurs: ['spur-one'], orphans: [], isolates: [], zombies: [] };

let stopDeferred: (() => void) | null = null;

async function rig(): Promise<Rig> {
  const caudex: ReturnType<typeof createCaudexSignals> = createCaudexSignals();
  const vault: VaultHandle = await setupVault({
    seed: { '/vault/alpha.md': '# alpha\n', '/vault/delta.md': ': cites :: [[alpha]]\n' },
    onIndex: caudex.onChange,
  });
  vi.useFakeTimers();
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const adapter: ToolAdapter = createToolAdapter();
  // each icon names its tab, so the spec finds a tab's button by its tool
  const components: Record<Tab, Component<any>> = {
    Outline: HostProbe,
    Tags: HostProbe,
    ContextBack,
    ContextFore,
    ContextPhase,
  };
  for (const tab of TABS) {
    adapter.register({
      id: tab,
      title: tab,
      tag: `${tab.toLowerCase()}-view`,
      icon: `<svg data-tab="${tab}"></svg>`,
      component: components[tab],
    });
  }
  const node: MultiplexNode = get(multiplex).children[2].children[0];
  const documents: Writable<Record<string, { filename: string; path: string }>> = writable({
    'doc-alpha': { filename: 'alpha.md', path: '/vault/alpha.md' },
  });
  const focusItem: FocusItem = rigFocusItem(writable('doc-alpha'));
  const settings: Writable<Settings> = writable({ wikilinks: { linkDisplay: 'filename' } } as Settings);
  const context: Map<string, unknown> = new Map<string, unknown>([
    [CTX.MULTIPLEX, multiplex],
    [CTX.TOOL_ADAPTER, adapter],
    [CTX.DOCUMENTS, documents],
    [CTX.CAUDEX_SIGNALS, caudex],
    [CTX.SYNTH, vault.synth],
    [CTX.SETTINGS, settings],
    [CTX.VAULT_CONFIG, createConfigStore(createConfigSignals())],
    [CTX.HOVER, createHoverService({ caudex: vault.synth.caudex, settings, tool: (id: string): Tool | undefined => adapter.get(id) })],
    [CTX.NAVIGATE, { openByFilename: async (): Promise<void> => {} }],
    [CTX.FOCUS_ITEM, focusItem],
    [CTX.SIDEBARS, createSidebars()],
    [CTX.INDEX_LOG_REVEAL, createLogReveal()],
    [CTX.DRAG_DROP_INDICATOR, createDragDropIndicator()],
    [CTX.KNOWTREE_LOG_REVEAL, createLogReveal()],
    [CTX.IS_DARK, writable<boolean>(false)],
    [CTX.ACTIVE_NODE_ID, writable<string>('')],
    [CTX.ACTIVE_NODE_ID_WITH_EDITOR, writable<string>('')],
  ]);
  // the app's other panes keep the lagged active-doc store live, so a view reads it at mount
  stopDeferred = focusItem.deferredFocusItemId.subscribe((): void => {});
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(View, { target, props: { node }, context });
  flushSync();
  vi.runAllTimers();
  flushSync();
  const item = (tab: Tab): string => (node.itemIds ?? [])[TABS.indexOf(tab)];
  const button = (tab: Tab): HTMLButtonElement =>
    target.querySelector(`.icon-tab svg[data-tab="${tab}"]`)?.closest('.icon-tab') as HTMLButtonElement;
  return {
    vault,
    multiplex,
    target,
    item,
    click: (tab: Tab): void => { button(tab).click(); flushSync(); },
    isActive: (tab: Tab): boolean => button(tab).classList.contains('active'),
    shown: (tab: Tab): HTMLElement | null => target.querySelector(
      tab === 'ContextPhase'
        ? `.context-content[data-drag-zone="context-phase:${item(tab)}"]`
        : `.context-content[data-drag-zone="context-refs:${item(tab)}:${tab === 'ContextBack' ? 'back' : 'fore'}"]`,
    ),
    names: (): string[] => [...target.querySelectorAll('.item-name')].map((el: Element): string => (el.textContent ?? '').trim()),
    loadingCount: (): number => target.querySelectorAll('.context-loading').length,
    errors: (): string[] => [...target.querySelectorAll('.context-load-error')].map((el: Element): string => el.textContent ?? ''),
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

/** past the next paint: the views' deferred loads start */
function paint(): void {
  vi.runAllTimers();
  flushSync();
}

/** let settled loads land, then render */
async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  flushSync();
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  deserializeViewStates({});
  loads.refs.length = 0;
  loads.unlinked.length = 0;
  loads.phase.length = 0;
});

afterEach(() => {
  stopDeferred?.();
  stopDeferred = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ================================================================== switching

describe('a context tool button switches the view at once, and its data loads separately', () => {

  // success

  it('a click makes the tool active and shows its view in the same tick, while its data load is pending', async () => {
    const r: Rig = await rig();
    r.click('ContextBack');
    expect(r.isActive('ContextBack')).toBe(true);
    expect(r.isActive('Outline')).toBe(false);
    expect(r.shown('ContextBack')).not.toBeNull();
    expect(loads.refs).toEqual([]);
    paint();
    expect(loads.refs).toHaveLength(1);
    expect(r.shown('ContextBack')).not.toBeNull();
    r.destroy();
  });

  it('the data fills in when the load resolves', async () => {
    const r: Rig = await rig();
    r.click('ContextBack');
    paint();
    loads.refs[0].resolve(BACK);
    loads.unlinked[0].resolve(['alpha-mention']);
    await settle();
    expect(r.names()).toEqual(expect.arrayContaining(['delta', 'alpha-mention']));
    expect(r.loadingCount()).toBe(0);
    r.destroy();
  });

  it('the phase view fills in from its own load', async () => {
    const r: Rig = await rig();
    r.click('ContextPhase');
    expect(r.shown('ContextPhase')).not.toBeNull();
    paint();
    loads.phase[0].resolve(PHASE);
    await settle();
    expect(r.names()).toContain('spur-one');
    expect(r.loadingCount()).toBe(0);
    r.destroy();
  });

  // edge

  it('EDGE: while the data loads, the view shows its panes with a calm loading state, not a blank view', async () => {
    const r: Rig = await rig();
    r.click('ContextBack');
    paint();
    const titles: string[] = [...r.target.querySelectorAll('.pane-title')].map((el: Element): string => el.textContent ?? '');
    expect(titles).toEqual(['Linked Mentions', 'Unlinked Mentions']);
    expect(r.loadingCount()).toBe(2);
    expect(r.target.querySelector('.context-toolbar input')).not.toBeNull();
    loads.refs[0].resolve(BACK);
    await settle();
    expect(r.loadingCount()).toBe(1);
    r.destroy();
  });

  it('EDGE: switching tools mid-load never applies the stale result to the new tool', async () => {
    const r: Rig = await rig();
    r.click('ContextFore');
    paint();
    r.click('ContextBack');
    paint();
    loads.refs[0].resolve(FORE);
    await settle();
    expect(r.shown('ContextBack')).not.toBeNull();
    expect(r.names()).not.toContain('beta');
    expect(r.loadingCount()).toBe(2);
    loads.refs[1].resolve(BACK);
    await settle();
    expect(r.names()).toContain('delta');
    expect(r.names()).not.toContain('beta');
    r.destroy();
  });

  it('EDGE: rapid switching stays responsive, ends on the last tool clicked, and loads only its data', async () => {
    const r: Rig = await rig();
    r.click('ContextFore');
    r.click('ContextPhase');
    r.click('ContextBack');
    r.click('ContextPhase');
    expect(r.isActive('ContextPhase')).toBe(true);
    expect(TABS.filter((tab: Tab): boolean => r.isActive(tab))).toEqual(['ContextPhase']);
    expect(r.shown('ContextPhase')).not.toBeNull();
    paint();
    expect(loads.refs).toEqual([]);
    expect(loads.unlinked).toEqual([]);
    expect(loads.phase).toHaveLength(1);
    r.destroy();
  });

  // failure

  it('FAILURE: a failed load shows its error in the view, and switching tools keeps working', async () => {
    const r: Rig = await rig();
    r.click('ContextBack');
    paint();
    loads.refs[0].reject(new Error('the index is not built'));
    await settle();
    expect(r.errors()).toEqual([expect.stringContaining('the index is not built')]);
    r.click('ContextPhase');
    expect(r.isActive('ContextPhase')).toBe(true);
    expect(r.shown('ContextPhase')).not.toBeNull();
    paint();
    loads.phase[0].resolve(PHASE);
    await settle();
    expect(r.names()).toContain('spur-one');
    expect(r.errors()).toEqual([]);
    r.destroy();
  });

  it('FAILURE: a failed phase load shows its error in the view', async () => {
    const r: Rig = await rig();
    r.click('ContextPhase');
    paint();
    loads.phase[0].reject(new Error('the index is not built'));
    await settle();
    expect(r.errors()).toEqual([expect.stringContaining('the index is not built')]);
    r.destroy();
  });

});
