/**
 * `Search.svelte` over the async cmd.search: rows come from answer.files, the newest run
 * wins, the query knobs reach the command, and a failure lands in the error row
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import Search from '$lib/gui/tools/search/Search.svelte';
import { answerOf, bodyHit, deferredSearch, filenameHit, type DeferredSearch } from '../../fixtures/deferred-search';
import { rigFocusItem } from '../../fixtures/focus-item';

const DEBOUNCE_MS: number = 150;

interface Mounted {
  target: HTMLElement;
  instance: Record<string, unknown>;
}

let mounted: Mounted | null = null;
let itemCounter: number = 0;

function mountSearch(stub: DeferredSearch, ready: boolean = true): HTMLElement {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const synth = {
    cmd: { search: stub.search },
    config: {
      resolveDocType: (): string => '',
      docTypeOpts: (): Record<string, unknown> => ({}),
      resolveMotif: (): { classes: string[]; muted: boolean } => ({ classes: [], muted: false }),
    },
    caudex: {
      fileContents: (): Record<string, string> => ({ '/vault/alpha.md': 'alpha line' }),
      describeRef: (name: string): { uri: null; state: 'void'; title: null; name: string } =>
        ({ uri: null, state: 'void', title: null, name }),
    },
  };
  const config = { subscribe: writable({}).subscribe };
  const instance: Record<string, unknown> = mount(Search, {
    target,
    props: { activeItemId: `search-spec-${++itemCounter}` },
    context: new Map<string, unknown>([
      [CTX.SYNTH, synth],
      [CTX.CAUDEX_SIGNALS, { revision: writable(1), ready: writable(ready), webRevision: writable(1) }],
      [CTX.SETTINGS, writable({ wikilinks: { linkDisplay: 'filename' } })],
      [CTX.VAULT_CONFIG, config],
      [CTX.NAVIGATE, { openFilePath: async (): Promise<void> => {} }],
      [CTX.HOVER, { show: (): void => {}, hide: (): void => {}, subscribe: writable({}).subscribe }],
      [CTX.FOCUS_ITEM, rigFocusItem(writable(''))],
      [CTX.SEARCH_FOCUS_REQ, writable(0)],
      [CTX.EDITOR_SEARCH_HIGHLIGHTS, writable([])],
      [CTX.IS_DARK, writable<boolean>(false)],
    ]),
  });
  mounted = { target, instance };
  flushSync();
  return target;
}

async function typeQuery(target: HTMLElement, text: string): Promise<void> {
  const input: HTMLInputElement = target.querySelector('.search-header input') as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
  flushSync();
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
}

function resultsText(target: HTMLElement): string {
  return (target.querySelector('.search-results') as HTMLElement).textContent ?? '';
}

function errorRow(target: HTMLElement): string | null {
  return target.querySelector('.search-error')?.textContent ?? null;
}

function lastOpts(stub: DeferredSearch): Record<string, unknown> {
  return stub.search.mock.lastCall?.[1] as Record<string, unknown>;
}

beforeEach(() => {
  vi.useFakeTimers();
  // ClearableInput's bind:clientWidth needs it; the test DOM has none
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
});

afterEach(() => {
  if (mounted) {
    unmount(mounted.instance);
    mounted.target.remove();
    mounted = null;
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Search: results', () => {

  it('renders a row per file in answer.files', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    stub.pending[0].resolve(answerOf([bodyHit('alpha.md', 'alpha line')]));
    await settle();
    expect(resultsText(target)).toContain('alpha');
    expect(resultsText(target)).toContain('1 file · 1 match');
  });

  it('renders a filename-only file with no matches', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'bravo');
    stub.pending[0].resolve(answerOf([filenameHit('bravo.md')]));
    await settle();
    expect(resultsText(target)).toContain('bravo');
    expect(resultsText(target)).toContain('1 file · 0 matches');
  });

  it('does not search before the index is ready', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub, false);
    await typeQuery(target, 'alpha');
    expect(stub.search).not.toHaveBeenCalled();
  });

});

describe('Search: newest run wins', () => {

  it('drops a stale answer that resolves after a newer one', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'old');
    await typeQuery(target, 'new');
    stub.pending[1].resolve(answerOf([filenameHit('newer.md')]));
    await settle();
    stub.pending[0].resolve(answerOf([filenameHit('stale.md')]));
    await settle();
    expect(resultsText(target)).toContain('newer');
    expect(resultsText(target)).not.toContain('stale');
  });

  it('drops a stale rejection that lands after a newer answer', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'old');
    await typeQuery(target, 'new');
    stub.pending[1].resolve(answerOf([filenameHit('newer.md')]));
    await settle();
    stub.pending[0].reject(new Error('stale failure'));
    await settle();
    expect(errorRow(target)).toBeNull();
    expect(resultsText(target)).toContain('newer');
  });

});

describe('Search: query knobs', () => {

  it('sends the default knobs: case off, every field on', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    expect(stub.search).toHaveBeenCalledWith('alpha', {
      caseSensitive: false,
      fields: { filename: true, body: true, metadata: true },
    });
  });

  it('sends caseSensitive true after the match-case toggle', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    (target.querySelector('button[title="Match Case"]') as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(lastOpts(stub).caseSensitive).toBe(true);
  });

  it.each([
    ['filenames', { filename: false, body: true, metadata: true }],
    ['metadata', { filename: true, body: true, metadata: false }],
    ['content', { filename: true, body: false, metadata: true }],
  ])('turning off the %s filter sends it as a field off', async (label: string, fields: Record<string, boolean>) => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    const buttons: HTMLElement[] = [...target.querySelectorAll<HTMLElement>('.filter-btn')];
    (buttons.find((b: HTMLElement): boolean => b.textContent === label) as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(lastOpts(stub).fields).toEqual(fields);
  });

});

describe('Search: failure tier', () => {

  it('shows a rejected search message in the error row', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    stub.pending[0].reject(new Error('index exploded'));
    await settle();
    expect(errorRow(target)).toBe('index exploded');
  });

  it('clears earlier results when a search rejects', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    stub.pending[0].resolve(answerOf([bodyHit('alpha.md', 'alpha line')]));
    await settle();
    await typeQuery(target, 'alphas');
    stub.pending[1].reject(new Error('index exploded'));
    await settle();
    expect(resultsText(target)).toContain('No results found');
  });

  it('shows answer.errors in the error row', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, '/[/');
    stub.pending[0].resolve(answerOf([], ['invalid regex']));
    await settle();
    expect(errorRow(target)).toBe('invalid regex');
  });

  it('clears the error row on a later success', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountSearch(stub);
    await typeQuery(target, 'alpha');
    stub.pending[0].reject(new Error('index exploded'));
    await settle();
    await typeQuery(target, 'alphas');
    stub.pending[1].resolve(answerOf([filenameHit('alphas.md')]));
    await settle();
    expect(errorRow(target)).toBeNull();
  });

});
