/**
 * tests for ToolHost: the one way a tool gets mounted. It resolves the tool's
 * component, gives the subtree one host identity ({ tool, paneId, zen }), and
 * contains a tool's load failure or crash in its own error card
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { deserializeViewStates, serializeViewStates } from '$lib/gui/tools/tool-state';
import ToolHostHarness from './fixtures/ToolHostHarness.svelte';
import HostProbe, { probes } from './fixtures/HostProbe.svelte';
import NestedHostProbe from './fixtures/NestedHostProbe.svelte';
import CrashProbe from './fixtures/CrashProbe.svelte';
import { reactiveProps } from './fixtures/reactive-props.svelte';

const PROBE: Tool = { id: 'Probe', title: 'Probe', tag: 'probe-view', icon: '', component: HostProbe };
/** a second id on the same component: the host, not the component, names the tool */
const PROBE_TWIN: Tool = { ...PROBE, id: 'ProbeTwin' };
const INNER: Tool = { ...PROBE, id: 'Inner' };
const OUTER: Tool = { id: 'Outer', title: 'Outer', tag: 'outer-view', icon: '', component: NestedHostProbe };
const CRASH: Tool = { id: 'Crash', title: 'Crash', tag: 'crash-view', icon: '', component: CrashProbe };

interface Deferred {
  promise: Promise<{ default: typeof HostProbe }>;
  resolve: () => void;
  reject: (e: Error) => void;
}

function deferredLoader(): Deferred {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<{ default: typeof HostProbe }>((res, rej) => {
    resolve = (): void => res({ default: HostProbe });
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAdapter(tools: Tool[]): ToolAdapter {
  const adapter: ToolAdapter = createToolAdapter();
  for (const tool of tools) adapter.register(tool);
  return adapter;
}

function mountHost(adapter: ToolAdapter, tool: Tool, itemId: string | null, zen: boolean = false) {
  const props = reactiveProps({ adapter, tool, itemId, zen });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, any> = mount(ToolHostHarness, { target, props });
  flushSync();
  return {
    props,
    target,
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

/** a settled promise chain: the lazy loader resolves, then ToolHost's .then runs */
async function settle(): Promise<void> {
  for (let i: number = 0; i < 5; i++) await tick();
  flushSync();
}

beforeEach(() => {
  probes.length = 0;
  deserializeViewStates({});
});

afterEach(() => {
  probes.length = 0;
});

describe('ToolHost: host identity', () => {

  it('gives the tool its host: the tool, the pane id, not zen', () => {
    const h = mountHost(makeAdapter([PROBE]), PROBE, 'item-a');
    expect(probes).toHaveLength(1);
    expect(probes[0].host?.tool.id).toBe('Probe');
    expect(probes[0].host?.paneId).toBe('item-a');
    expect(probes[0].host?.zen).toBe(false);
    expect(probes[0].paneId).toBe('item-a');
    expect(probes[0].activeItemId).toBe('item-a');
    h.destroy();
  });

  it('zen: the tool gets the item but no pane id, so nothing persists under it', () => {
    const h = mountHost(makeAdapter([PROBE]), PROBE, 'item-a', true);
    expect(probes[0].activeItemId).toBe('item-a');
    expect(probes[0].host?.zen).toBe(true);
    expect(probes[0].host?.paneId).toBeNull();
    expect(probes[0].paneId).toBeNull();
    h.destroy();
  });

  it('a tool embedded through its own ToolHost reads the inner tool', () => {
    const h = mountHost(makeAdapter([OUTER, INNER]), OUTER, 'item-a');
    expect(probes).toHaveLength(1);
    expect(probes[0].host?.tool.id).toBe('Inner');
    expect(probes[0].host?.paneId).toBe('item-a:inner');
    h.destroy();
  });

  it('outside any host, useHost is null and the pane id is null', () => {
    const target: HTMLElement = document.createElement('div');
    const instance: Record<string, any> = mount(HostProbe, { target, props: { activeItemId: 'item-a' } });
    flushSync();
    expect(probes[0].host).toBeNull();
    expect(probes[0].paneId).toBeNull();
    unmount(instance);
  });

});

describe('ToolHost: remounts when the hosted identity changes', () => {

  it('switching between two tool ids on one component remounts and reads the new id', () => {
    const h = mountHost(makeAdapter([PROBE, PROBE_TWIN]), PROBE, 'item-a');
    h.props.tool = PROBE_TWIN;
    flushSync();
    expect(probes).toHaveLength(2);
    expect(probes[0].destroyed).toBe(true);
    expect(probes[1].host?.tool.id).toBe('ProbeTwin');
    h.destroy();
  });

  it('switching to a tool on another component never mounts the old component under the new tool', () => {
    const h = mountHost(makeAdapter([PROBE, CRASH]), PROBE, 'item-a');
    h.props.tool = CRASH;
    flushSync();
    expect(probes).toHaveLength(1);
    expect(probes[0].destroyed).toBe(true);
    expect(h.target.textContent).toContain('item-a rendered');
    h.destroy();
  });

  it('a crash in one tool does not carry into the next tool', () => {
    const h = mountHost(makeAdapter([CRASH, PROBE]), CRASH, 'crash-a');
    h.props.tool = PROBE;
    flushSync();
    expect(h.target.textContent).not.toContain('this view crashed');
    expect(probes).toHaveLength(1);
    expect(probes[0].host?.tool.id).toBe('Probe');
    h.destroy();
  });

  // a pane holding two tabs of the same tool: a tab switch keeps the tool but
  // changes the item. Each tab's state must land under its own id.
  it('switching between two items of the same tool remounts under the new item', () => {
    deserializeViewStates({ 'item-b': { value: 9 } });
    const h = mountHost(makeAdapter([PROBE]), PROBE, 'item-a');
    probes[0].setValue(4);
    flushSync();

    h.props.itemId = 'item-b';
    flushSync();

    expect(probes).toHaveLength(2);
    expect(probes[0].destroyed).toBe(true);
    expect(probes[1].paneId).toBe('item-b');
    expect(probes[1].host?.paneId).toBe('item-b');
    expect(probes[1].saved.value).toBe(9);
    const states = serializeViewStates();
    expect(states['item-a'].value).toBe(4);
    expect(states['item-b'].value).toBe(9);
    h.destroy();
  });

  // Svelte updates an outgoing component's props before tearing it down, so a
  // live prop read at destroy would name the incoming item
  it('the outgoing tool still sees its own item while it tears down', () => {
    const h = mountHost(makeAdapter([PROBE]), PROBE, 'item-a');
    h.props.itemId = 'item-b';
    flushSync();
    expect(probes[0].itemAtDestroy).toBe('item-a');
    expect(probes[0].itemsSeen).toEqual(['item-a']);
    h.destroy();
    expect(probes[1].itemAtDestroy).toBe('item-b');
  });

});

describe('ToolHost: component resolution', () => {

  it('mounts a lazy tool once its loader resolves', async () => {
    const d: Deferred = deferredLoader();
    const LAZY: Tool = { ...PROBE, id: 'Lazy', component: undefined, componentLoader: () => d.promise };
    const h = mountHost(makeAdapter([LAZY]), LAZY, 'item-a');
    expect(probes).toHaveLength(0);
    d.resolve();
    await settle();
    expect(probes).toHaveLength(1);
    expect(probes[0].host?.tool.id).toBe('Lazy');
    h.destroy();
  });

  it('a lazy load that lands after a switch away does not mount the old tool', async () => {
    const d: Deferred = deferredLoader();
    const LAZY: Tool = { ...PROBE, id: 'Lazy', component: undefined, componentLoader: () => d.promise };
    const h = mountHost(makeAdapter([LAZY, PROBE]), LAZY, 'item-a');
    h.props.tool = PROBE;
    flushSync();
    d.resolve();
    await settle();
    expect(probes).toHaveLength(1);
    expect(probes[0].host?.tool.id).toBe('Probe');
    h.destroy();
  });

  it('a failed lazy load shows the error card with the message, and Retry loads again', async () => {
    let attempt: number = 0;
    const LAZY: Tool = {
      ...PROBE, id: 'Lazy', component: undefined,
      componentLoader: (): Promise<{ default: typeof HostProbe }> => {
        attempt += 1;
        return attempt === 1 ? Promise.reject(new Error('chunk went missing')) : Promise.resolve({ default: HostProbe });
      },
    };
    const h = mountHost(makeAdapter([LAZY]), LAZY, 'item-a');
    await settle();
    expect(h.target.textContent).toContain('this view failed to load');
    expect(h.target.textContent).toContain('chunk went missing');
    expect(probes).toHaveLength(0);

    (h.target.querySelector('.view-error-retry') as HTMLButtonElement).click();
    await settle();
    expect(h.target.textContent).not.toContain('failed to load');
    expect(probes).toHaveLength(1);
    h.destroy();
  });

  it('a tool that crashes shows the crash card in its own host', () => {
    const h = mountHost(makeAdapter([CRASH]), CRASH, 'crash-a');
    expect(h.target.textContent).toContain('this view crashed');
    expect(h.target.textContent).toContain('crash probe failed for crash-a');
    h.destroy();
  });

  it('a crash in one item does not carry into the next item', () => {
    const h = mountHost(makeAdapter([CRASH]), CRASH, 'crash-a');
    h.props.itemId = 'item-b';
    flushSync();
    expect(h.target.textContent).not.toContain('this view crashed');
    expect(h.target.textContent).toContain('item-b rendered');
    h.destroy();
  });

  it('a tool with neither component nor loader fails loudly', () => {
    const BARE: Tool = { id: 'Bare', title: 'Bare', tag: 'bare-view', icon: '' };
    expect(() => mountHost(makeAdapter([BARE]), BARE, 'item-a')).toThrow(/Bare/);
  });

});
