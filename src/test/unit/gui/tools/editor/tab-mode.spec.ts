/**
 * tests for useTabMode: each editor tab's own edit/live/preview choice. It is
 * saved with the tab's view state (so it survives a tab switch and a restart),
 * and setting the app default clears every tab's choice, mounted or not
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { deserializeViewStates, serializeViewStates, type ViewState } from '$lib/gui/tools/tool-state';
import { broadcastDefaultMode } from '$lib/gui/tools/editor/util/tab-mode.svelte';
import { writable, type Writable } from 'svelte/store';
import { CTX } from '$lib/gui/context';
import type { GlobalEditorMode } from '$lib/gui/state';
import ToolHostHarness from '../fixtures/ToolHostHarness.svelte';
import { reactiveProps } from '../fixtures/reactive-props.svelte';
import TabModeProbe, { tabModes } from './fixtures/TabModeProbe.svelte';

// the app's default mode broadcast: each spec builds its own
let globalEditorMode: Writable<GlobalEditorMode | null> = writable(null);

const EDITOR: Tool = { id: 'Editor', title: 'Editor', tag: 'editor-view', icon: '', component: TabModeProbe };

function mountTab(itemId: string, zen: boolean = false) {
  const adapter: ToolAdapter = createToolAdapter();
  adapter.register(EDITOR);
  const context: Map<string, unknown> = new Map<string, unknown>([[CTX.GLOBAL_EDITOR_MODE, globalEditorMode]]);
  const props = reactiveProps({ adapter, tool: EDITOR, itemId, zen, context });
  const target: HTMLElement = document.createElement('div');
  const instance: Record<string, any> = mount(ToolHostHarness, { target, props });
  flushSync();
  return {
    props,
    target,
    destroy: (): void => { unmount(instance); },
  };
}

function current() {
  return tabModes[tabModes.length - 1];
}

beforeEach(() => {
  tabModes.length = 0;
  deserializeViewStates({});
  globalEditorMode = writable(null);
});

describe('useTabMode: the per-tab choice', () => {

  it('a tab with no saved choice follows the default', () => {
    const h = mountTab('tab-a');
    expect(current().choice).toBeUndefined();
    h.destroy();
  });

  it('a choice is saved under the tab', () => {
    const h = mountTab('tab-a');
    current().choose('preview');
    flushSync();
    expect(current().choice).toBe('preview');
    expect(serializeViewStates()['tab-a'].editorMode).toBe('preview');
    h.destroy();
  });

  it('switching tabs keeps each tab its own choice', () => {
    const h = mountTab('tab-a');
    current().choose('edit');
    flushSync();
    h.props.itemId = 'tab-b';
    flushSync();
    expect(current().choice).toBeUndefined();
    current().choose('preview');
    flushSync();
    h.props.itemId = 'tab-a';
    flushSync();
    expect(current().choice).toBe('edit');
    h.props.itemId = 'tab-b';
    flushSync();
    expect(current().choice).toBe('preview');
    h.destroy();
  });

  it('a choice survives a restart (dump, then restore)', () => {
    const h = mountTab('tab-a');
    current().choose('edit');
    flushSync();
    h.destroy();
    const dumped: Record<string, ViewState> = JSON.parse(JSON.stringify(serializeViewStates()));
    deserializeViewStates(dumped);
    const again = mountTab('tab-a');
    expect(current().choice).toBe('edit');
    again.destroy();
  });

  it('zen: a choice holds for the mount but is not saved', () => {
    const h = mountTab('tab-a', true);
    current().choose('preview');
    flushSync();
    expect(current().choice).toBe('preview');
    expect(serializeViewStates()['tab-a']).toBeUndefined();
    h.destroy();
  });

});

describe('useTabMode: setting the app default', () => {

  it('clears the mounted tab\'s choice', () => {
    const h = mountTab('tab-a');
    current().choose('edit');
    flushSync();
    broadcastDefaultMode(globalEditorMode, 'preview');
    flushSync();
    expect(current().choice).toBeUndefined();
    expect(serializeViewStates()['tab-a']?.editorMode).toBeUndefined();
    h.destroy();
  });

  it('clears the saved choice of a tab that is not mounted', () => {
    deserializeViewStates({ 'tab-b': { editorMode: 'edit', scrollTop: 3 } });
    const h = mountTab('tab-a');
    broadcastDefaultMode(globalEditorMode, 'preview');
    flushSync();
    h.props.itemId = 'tab-b';
    flushSync();
    expect(current().choice).toBeUndefined();
    expect(serializeViewStates()['tab-b'].scrollTop).toBe(3);
    h.destroy();
  });

  // a tab mounts after the broadcast already happened: it must not read that
  // earlier broadcast as a fresh one and drop the choice it saved since
  it('a choice made after a broadcast survives the tab remounting', () => {
    const h = mountTab('tab-a');
    broadcastDefaultMode(globalEditorMode, 'preview');
    flushSync();
    current().choose('edit');
    flushSync();
    h.props.itemId = 'tab-b';
    flushSync();
    h.props.itemId = 'tab-a';
    flushSync();
    expect(current().choice).toBe('edit');
    h.destroy();
  });

  it('each broadcast publishes the mode with a new sequence number', () => {
    broadcastDefaultMode(globalEditorMode, 'edit');
    broadcastDefaultMode(globalEditorMode, 'edit');
    let seen: { mode: string; seq: number } | null = null;
    const stop: () => void = globalEditorMode.subscribe((g) => { seen = g; });
    stop();
    expect(seen).toEqual({ mode: 'edit', seq: 2 });
  });

});

describe('useTabMode: failure', () => {

  it('a saved choice that is not a mode fails loudly', () => {
    deserializeViewStates({ 'tab-a': { editorMode: 'bogus' } });
    const h = mountTab('tab-a');
    expect(h.target.textContent).toContain('this view crashed');
    expect(h.target.textContent).toContain('bogus');
    h.destroy();
  });

});
