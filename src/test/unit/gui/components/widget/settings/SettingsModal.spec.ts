import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { get, writable, type Writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import { createSettingsOpenReq } from '$lib/gui/state';
import type { Tool } from '$lib/gui/tools/tool-contract';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

import SettingsModal from '$lib/gui/components/widget/settings/SettingsModal.svelte';

/**
 * the settings modal closes from the × and the backdrop, whatever the user changed
 * while it was open, and its sidebar filter reaches the text on every page, tool
 * settings pages included
 */

interface Mocks {
  settings: Writable<Record<string, unknown>> & { persist: () => Promise<void> };
  synth: Record<string, unknown>;
  toolAdapter: { getAll: () => unknown[] };
}

function mocks(loadConfig: () => Promise<unknown>, tools: Tool[] = []): Mocks {
  const store: Writable<Record<string, unknown>> = writable({ path: '/vault', delDest: 'trash' });
  return {
    settings: { ...store, persist: vi.fn().mockResolvedValue(undefined) },
    synth: {
      config: { read: vi.fn(loadConfig), save: vi.fn().mockResolvedValue('') },
      reload: vi.fn().mockResolvedValue(undefined),
    },
    toolAdapter: { getAll: (): unknown[] => tools },
  };
}

/** the Editor tool as the sidebar lists it: its settings page text is in the generated index */
const EDITOR_TOOL: Tool = { id: 'Editor', title: 'Editor', tag: 'editor-view', icon: '' };

const LOADED: () => Promise<unknown> = async (): Promise<unknown> =>
  ({ config: {}, format: 'toml', filePath: '/vault/config.toml', text: '', status: 'idle' });

let target: HTMLElement;
let modal: Record<string, unknown> | null = null;

async function open(m: Mocks): Promise<void> {
  target = document.body.appendChild(document.createElement('div'));
  const context: Map<string, unknown> = new Map();
  context.set(CTX.SETTINGS, m.settings);

  context.set(CTX.SYNTH, m.synth);

  context.set(CTX.TOOL_ADAPTER, m.toolAdapter);

  context.set(CTX.THEME, writable<string>('light'));

  context.set(CTX.IS_DARK, writable<boolean>(false));

  context.set(CTX.SETTINGS_OPEN_REQ, createSettingsOpenReq());
  modal = mount(SettingsModal, { target, context, props: { isOpen: true } });
  flushSync();
  await tick();
}

/** open the Files page and pick a delete destination */
function changeDelDest(value: string): void {
  const tab: HTMLElement = [...target.querySelectorAll<HTMLElement>('.settings-tab')]
    .find((t: HTMLElement): boolean => t.textContent?.trim() === 'Files')!;
  tab.click();
  flushSync();
  const select: HTMLSelectElement = target.querySelector('#delDest')!;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

function isShown(): boolean {
  return target.querySelector('.settings-modal') !== null;
}

/** type into the sidebar filter box */
function filterBy(query: string): void {
  const input: HTMLInputElement = target.querySelector('.settings-filter-wrap input')!;
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

/** the sidebar tab labels left showing */
function shownTabs(): string[] {
  const tabs: HTMLElement[] = [...target.querySelectorAll<HTMLElement>('.settings-tab')];
  return tabs.map((t: HTMLElement): string => t.textContent?.trim() ?? '');
}

// jsdom lacks ResizeObserver; Svelte's `bind:clientWidth` (ClearableInput) needs it
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (modal) void unmount(modal);
  modal = null;
  target?.remove();
});

describe('SettingsModal: closing', () => {

  it('the × closes it', async () => {
    await open(mocks(LOADED));
    expect(isShown()).toBe(true);
    target.querySelector<HTMLButtonElement>('.modal-close')!.click();
    flushSync();
    expect(isShown()).toBe(false);
  });

  it('the backdrop closes it', async () => {
    await open(mocks(LOADED));
    target.querySelector<HTMLElement>('.modal-backdrop')!.click();
    flushSync();
    expect(isShown()).toBe(false);
  });

  it('the × closes it after a setting changed', async () => {
    const m: Mocks = mocks(LOADED);
    await open(m);
    changeDelDest('rm');
    expect(get(m.settings).delDest).toBe('rm');
    target.querySelector<HTMLButtonElement>('.modal-close')!.click();
    flushSync();
    expect(isShown()).toBe(false);
  });

  it('the backdrop closes it after a setting changed', async () => {
    await open(mocks(LOADED));
    changeDelDest('rm');
    target.querySelector<HTMLElement>('.modal-backdrop')!.click();
    flushSync();
    expect(isShown()).toBe(false);
  });

  it('FAIL: the × closes it when the vault config cannot load', async () => {
    await open(mocks(async (): Promise<unknown> => { throw new Error('config.toml unreadable'); }));
    target.querySelector<HTMLButtonElement>('.modal-close')!.click();
    flushSync();
    expect(isShown()).toBe(false);
  });

});

describe('SettingsModal: filter', () => {

  it('"auto save" brings up the Editor tool tab through its settings page text', async () => {
    await open(mocks(LOADED, [EDITOR_TOOL]));
    filterBy('auto save');
    expect(shownTabs()).toContain('Editor');
  });

  it('a tool tab matches on its title', async () => {
    await open(mocks(LOADED, [EDITOR_TOOL]));
    filterBy('edit');
    expect(shownTabs()).toContain('Editor');
  });

  it('a tool tab hides when neither its title nor its page text matches', async () => {
    await open(mocks(LOADED, [EDITOR_TOOL]));
    filterBy('zzz');
    expect(shownTabs()).not.toContain('Editor');
  });

});
