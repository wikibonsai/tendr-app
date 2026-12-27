/**
 * `Wizard.svelte` over the async cmd.search: content (`?`) and metadata (`@`) modes render
 * answer.files, the newest run wins across terms and modes, the query knobs reach the
 * command, and a failure is logged with no unhandled rejection
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import Wizard from '$lib/gui/wizard/Wizard.svelte';
import { answerOf, bodyHit, deferredSearch, filenameHit, type DeferredSearch } from '../fixtures/deferred-search';
import { logged } from '../../fixtures/logged';

interface Mounted {
  target: HTMLElement;
  instance: Record<string, unknown>;
}

type RejectionListener = (reason: unknown) => void;
interface RejectionEvents {
  on(event: 'unhandledRejection', listener: RejectionListener): void;
  off(event: 'unhandledRejection', listener: RejectionListener): void;
}

/** the spec tsconfig carries no node types */
const nodeProcess: RejectionEvents = (globalThis as unknown as { process: RejectionEvents }).process;

let mounted: Mounted | null = null;

/** file mode reads caudex nodes and the doctype prefixes, not cmd.search */
interface FileModeVault {
  notes: string[];
  doctypes: Record<string, { prefix?: string }>;
}

function mountWizard(
  stub: DeferredSearch,
  settings: Record<string, unknown> = {},
  vault: FileModeVault = { notes: [], doctypes: {} },
): HTMLElement {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const config = { subscribe: writable({}).subscribe };
  const synthConfig = {
    docTypeOpts: (): Record<string, unknown> => vault.doctypes,
    resolveMotif: (): Record<string, unknown> => ({ classes: [] }),
  };
  const nodes: { data: { filename: string; uri: string } }[] = vault.notes.map((fn: string) => ({ data: { filename: fn, uri: `/v/${fn}.md` } }));
  const synthCaudex = {
    inst: () => ({ nodes: () => nodes }),
    describeRef: (): { state: string } => ({ state: 'tended' }),
  };
  const instance: Record<string, unknown> = mount(Wizard, {
    target,
    props: { isOpen: true },
    context: new Map<string, unknown>([
      [CTX.SYNTH, { cmd: { search: stub.search }, config: synthConfig, caudex: synthCaudex }],
      [CTX.CAUDEX_SIGNALS, { revision: writable(1), ready: writable(true) }],
      [CTX.SETTINGS, writable(settings)],
      [CTX.VAULT_CONFIG, config],
      [CTX.NAVIGATE, {}],
      [CTX.PLATFORM, {}],
      [CTX.FILE_OPS, {}],
      [CTX.TOASTS, { fail: vi.fn() }],
      [CTX.FS_CHANGED, writable(0)],
      [CTX.IS_DARK, writable<boolean>(false)],
    ]),
  });
  mounted = { target, instance };
  flushSync();
  return target;
}

function typeQuery(target: HTMLElement, text: string): void {
  const input: HTMLInputElement = target.querySelector('.wizard-input') as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

async function settle(): Promise<void> {
  await tick();
  flushSync();
}

function filenames(target: HTMLElement): (string | null)[] {
  return [...target.querySelectorAll('.wizard-item-filename')].map((el: Element): string | null => el.textContent);
}

function lastOpts(stub: DeferredSearch): Record<string, unknown> {
  return stub.search.mock.lastCall?.[1] as Record<string, unknown>;
}

afterEach(() => {
  if (mounted) {
    unmount(mounted.instance);
    mounted.target.remove();
    mounted = null;
  }
  vi.restoreAllMocks();
});

describe('Wizard: results', () => {

  it('content mode renders answer.files with the match line', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?alpha');
    stub.pending[0].resolve(answerOf([bodyHit('alpha.md', '  alpha line  ')]));
    await settle();
    expect(filenames(target)).toEqual(['alpha.md']);
    expect(target.querySelector('.wizard-item-preview')?.textContent).toBe('alpha line');
  });

  it('content mode renders a filename-only file with no preview', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?bravo');
    stub.pending[0].resolve(answerOf([filenameHit('bravo.md')]));
    await settle();
    expect(filenames(target)).toEqual(['bravo.md']);
    expect(target.querySelector('.wizard-item-preview')).toBeNull();
  });

  it('metadata mode renders answer.files', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '@alpha');
    stub.pending[0].resolve(answerOf([bodyHit('alpha.md', ': tag :: alpha')]));
    await settle();
    expect(filenames(target)).toEqual(['alpha.md']);
  });

  it('metadata mode renders a filename-only file with no preview', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '@bravo');
    stub.pending[0].resolve(answerOf([filenameHit('bravo.md')]));
    await settle();
    expect(filenames(target)).toEqual(['bravo.md']);
    expect(target.querySelector('.wizard-item-preview')).toBeNull();
  });

});

describe('Wizard: newest run wins', () => {

  it('drops a stale answer that resolves after a newer term', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?old');
    typeQuery(target, '?new');
    stub.pending[1].resolve(answerOf([filenameHit('newer.md')]));
    await settle();
    stub.pending[0].resolve(answerOf([filenameHit('stale.md')]));
    await settle();
    expect(filenames(target)).toEqual(['newer.md']);
  });

  it('drops a stale content answer after switching to metadata mode', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?term');
    typeQuery(target, '@term');
    stub.pending[1].resolve(answerOf([filenameHit('meta.md')]));
    await settle();
    stub.pending[0].resolve(answerOf([filenameHit('stale.md')]));
    await settle();
    expect(filenames(target)).toEqual(['meta.md']);
  });

  it('drops an answer that lands after the term was cleared', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?term');
    typeQuery(target, '?');
    stub.pending[0].resolve(answerOf([filenameHit('stale.md')]));
    await settle();
    typeQuery(target, '?next');   // the next term still waiting must not show the dropped answer
    expect(filenames(target)).toEqual([]);
  });

});

describe('Wizard: file mode ranking', () => {

  it('puts the exact name and its doctype-prefixed twin at the top', () => {
    const stub: DeferredSearch = deferredSearch();
    const notes: string[] = ['already', 'bread', 'reading-list', 'spread', 'thread', 'i.read', 'read'];
    const target: HTMLElement = mountWizard(stub, {}, { notes, doctypes: { index: { prefix: 'i.' } } });
    typeQuery(target, 'read');
    expect(filenames(target).slice(0, 3)).toEqual(['read', 'i.read', 'reading-list']);
    expect(stub.search).not.toHaveBeenCalled();
  });

  it('keeps the exact name when more than 20 notes match', () => {
    const stub: DeferredSearch = deferredSearch();
    const notes: string[] = [...Array.from({ length: 25 }, (_: unknown, i: number): string => `spread-${i}`), 'read'];
    const target: HTMLElement = mountWizard(stub, {}, { notes, doctypes: {} });
    typeQuery(target, 'read');
    expect(filenames(target)[0]).toBe('read');
  });

});

describe('Wizard: query knobs', () => {

  it('sends maxResults 20 with no fields in content mode', () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?alpha');
    expect(stub.search).toHaveBeenCalledWith('alpha', { maxResults: 20 });
  });

  it('sends metadata-only fields in metadata mode', () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '@alpha');
    expect(stub.search).toHaveBeenCalledWith('alpha', {
      maxResults: 20,
      fields: { filename: false, body: false, metadata: true },
    });
  });

  it('maxResults 20 overrides the search setting', () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub, { search: { maxResults: 50, fuzzy: 0.2 } });
    typeQuery(target, '?alpha');
    expect(lastOpts(stub).maxResults).toBe(20);
    expect(lastOpts(stub).fuzzy).toBe(0.2);
  });

});

describe('Wizard: failure tier', () => {

  it('a rejected search clears the old results', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?alpha');
    stub.pending[0].resolve(answerOf([filenameHit('old.md')]));
    await tick();
    await tick();
    expect(target.textContent).toContain('old.md');
    typeQuery(target, '?alphab');
    stub.pending[1].reject(new Error('index exploded'));
    await new Promise<void>((resolve): void => { setTimeout(resolve, 0); });
    await tick();
    expect(target.textContent).not.toContain('old.md');
  });

  it('shows an error the answer carries, beside any hits', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?alpha');
    stub.pending[0].resolve({ ...answerOf([filenameHit('kept.md')]), errors: ['invalid regex'] });
    await tick();
    await tick();
    expect(target.querySelector('[role="status"]')?.textContent).toBe('invalid regex');
    expect(target.textContent).toContain('kept.md');
  });

  it('a later clean answer clears the error', async () => {
    const stub: DeferredSearch = deferredSearch();
    const target: HTMLElement = mountWizard(stub);
    typeQuery(target, '?alpha');
    stub.pending[0].resolve({ ...answerOf([]), errors: ['invalid regex'] });
    await tick();
    await tick();
    typeQuery(target, '?alphab');
    stub.pending[1].resolve(answerOf([]));
    await tick();
    await tick();
    expect(target.querySelector('[role="status"]')).toBeNull();
    expect(target.textContent).toContain('No results found');
  });

  it('logs a rejected search and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => { unhandled.push(reason); };
    nodeProcess.on('unhandledRejection', onUnhandled);
    try {
      const stub: DeferredSearch = deferredSearch();
      const target: HTMLElement = mountWizard(stub);
      typeQuery(target, '?alpha');
      const failure: Error = new Error('index exploded');
      stub.pending[0].reject(failure);
      await new Promise<void>((resolve): void => { setTimeout(resolve, 0); });
      expect(logged('error')).toContainEqual(expect.objectContaining({ tag: '[wizard]', args: ['search failed:', failure] }));
      expect(unhandled).toEqual([]);
      await tick();
      expect(target.querySelector('[role="status"]')?.textContent).toBe('index exploded');
      expect(target.textContent).not.toContain('No results found');
    } finally {
      nodeProcess.off('unhandledRejection', onUnhandled);
    }
  });

});
