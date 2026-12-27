/**
 * tests for the config.toml draft composable behind SettingsModal — the
 * editable config draft every settings panel shares via context, with dirty tracking
 * and load/save I/O. The I/O is injected so this exercises the composable's state
 * machine (dirty, status transitions, guards) without a real filesystem. Runs inside a
 * mounted fixture because $state/$derived need a live component instance (memo.spec idiom)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ConfigDraftHarness, { type ConfigDraftHarnessApi } from '../fixtures/ConfigDraftHarness.svelte';
import { reactiveProps } from '../../../../tools/fixtures/reactive-props.svelte';
import type { ConfigDraftDeps } from '$lib/gui/components/widget/settings/config/draft.svelte';
import type * as synthesis from '@wikibonsai/synth-core';
import { trug } from '@wikibonsai/synth-core';

/** the raw file text the loader returns — the save path patches THIS (comments must survive) */
const TEXT: string = '[lint]\n'
                   + '  case_file = "kebab-case"  # keep me\n';

function fakeDeps(over: Partial<ConfigDraftDeps> = {}): ConfigDraftDeps {
  return {
    getVaultPath: (): string => '/vault',
    loadConfig: vi.fn(async (): Promise<synthesis.LoadedConfig> => ({
      config: { lint: { case_file: 'kebab-case' } },
      format: 'toml',
      filePath: '/vault/config.toml',
      status: 'idle',
      text: TEXT,
    })),
    saveConfig: vi.fn(async (_fp: string, _c: synthesis.ConfigObj, _fmt: synthesis.ConfigFmt, original: string): Promise<string> => original),
    reloadVaultConfig: vi.fn(async (): Promise<void> => {}),
    ...over,
  };
}

function mountHarness(deps: ConfigDraftDeps, autosaveMs?: number): { api: ConfigDraftHarnessApi; destroy: () => void } {
  let api: ConfigDraftHarnessApi | undefined;
  const props = reactiveProps({ deps, autosaveMs, onapi: (a: ConfigDraftHarnessApi): void => { api = a; } });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, any> = mount(ConfigDraftHarness, { target, props });
  flushSync();
  return { api: api!, destroy: (): void => { unmount(instance); target.remove(); } };
}

describe('createConfigDraft', () => {

  it('starts in a loading, non-dirty state', () => {
    const { api, destroy } = mountHarness(fakeDeps());
    expect(api.status()).toBe('loading');
    expect(api.dirty()).toBe(false);
    destroy();
  });

  it('load() pulls the config in, adopts its format/status, and is not dirty', async () => {
    const deps = fakeDeps();
    const { api, destroy } = mountHarness(deps);
    await api.load();
    flushSync();
    expect(deps.loadConfig).toHaveBeenCalledWith('/vault');
    expect(api.config()).toEqual({ lint: { case_file: 'kebab-case' } });
    expect(api.format()).toBe('toml');
    expect(api.status()).toBe('idle');
    expect(api.dirty()).toBe(false);
    destroy();
  });

  it('mutating the loaded config marks it dirty', async () => {
    const { api, destroy } = mountHarness(fakeDeps());
    await api.load();
    flushSync();
    api.mutate('title', 'My Vault');
    flushSync();
    expect(api.dirty()).toBe(true);
    destroy();
  });

  it('save() writes the draft, reloads the vault, marks saved + clean', async () => {
    const deps = fakeDeps();
    const { api, destroy } = mountHarness(deps);
    await api.load();
    flushSync();
    api.mutate('title', 'My Vault');
    flushSync();
    await api.save();
    flushSync();
    // the ORIGINAL text is threaded to the writer (so it can patch rather than re-dump)
    expect(deps.saveConfig).toHaveBeenCalledWith('/vault/config.toml', api.config(), 'toml', TEXT);
    expect(deps.reloadVaultConfig).toHaveBeenCalledWith('/vault');
    expect(api.status()).toBe('saved');
    expect(api.dirty()).toBe(false);
    destroy();
  });

  it('save() patches the original text so comments survive (no data loss end-to-end)', async () => {
    let written: string = '';
    const deps = fakeDeps({
      saveConfig: vi.fn(async (_fp: string, config: synthesis.ConfigObj, format: synthesis.ConfigFmt, original: string): Promise<string> => {
        written = trug.patchConfigString(original, config, format);
        return written;
      }),
    });
    const { api, destroy } = mountHarness(deps);
    await api.load();
    flushSync();
    api.mutate('lint', { case_file: 'snake_case' });
    flushSync();
    await api.save();
    flushSync();
    expect(written).toContain('# keep me');                 // comment preserved
    expect(written).toContain('case_file = "snake_case"');  // value updated
    destroy();
  });

  it('load() with no vault errors and does not hit the loader', async () => {
    const deps = fakeDeps({ getVaultPath: (): string => '' });
    const { api, destroy } = mountHarness(deps);
    await api.load();
    flushSync();
    expect(deps.loadConfig).not.toHaveBeenCalled();
    expect(api.status()).toBe('error');
    destroy();
  });

  it('save() before any successful load is a no-op (no file path yet)', async () => {
    const deps = fakeDeps();
    const { api, destroy } = mountHarness(deps);
    await api.save();
    flushSync();
    expect(deps.saveConfig).not.toHaveBeenCalled();
    destroy();
  });

  it('a loader failure surfaces as an error status', async () => {
    const deps = fakeDeps({ loadConfig: vi.fn(async (): Promise<synthesis.LoadedConfig> => { throw new Error('nope'); }) });
    const { api, destroy } = mountHarness(deps);
    await api.load();
    flushSync();
    expect(api.status()).toBe('error');
    destroy();
  });

});

describe('createConfigDraft — autosave', () => {

  const MS: number = 600;

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  async function loadedHarness(deps: ConfigDraftDeps): Promise<{ api: ConfigDraftHarnessApi; destroy: () => void }> {
    const h = mountHarness(deps, MS);
    await h.api.load();
    flushSync();
    return h;
  }

  // edit the draft, then run every timer the next few debounce windows fire
  async function editAndWait(api: ConfigDraftHarnessApi, value: string): Promise<void> {
    api.mutate('title', value);
    flushSync();
    await vi.advanceTimersByTimeAsync(MS * 6);
    flushSync();
  }

  it('an edit saves once after the debounce, then the draft is clean', async () => {
    const deps = fakeDeps();
    const { api, destroy } = await loadedHarness(deps);
    await editAndWait(api, 'New');
    expect(deps.saveConfig).toHaveBeenCalledTimes(1);
    expect(api.status()).toBe('saved');
    expect(api.dirty()).toBe(false);
    destroy();
  });

  it('FAILURE: a rejected save is tried once and not retried on a timer', async () => {
    const deps = fakeDeps({ saveConfig: vi.fn(async (): Promise<string> => { throw new Error('read-only'); }) });
    const { api, destroy } = await loadedHarness(deps);
    await editAndWait(api, 'New');
    expect(deps.saveConfig).toHaveBeenCalledTimes(1);
    expect(api.status()).toBe('error');
    expect(api.dirty()).toBe(true);
    destroy();
  });

  it('FAILURE: a rejected reload is not retried on a timer', async () => {
    const deps = fakeDeps({ reloadVaultConfig: vi.fn(async (): Promise<void> => { throw new Error('rescan failed'); }) });
    const { api, destroy } = await loadedHarness(deps);
    await editAndWait(api, 'New');
    expect(deps.saveConfig).toHaveBeenCalledTimes(1);
    expect(deps.reloadVaultConfig).toHaveBeenCalledTimes(1);
    expect(api.status()).toBe('error');
    destroy();
  });

  it('EDGE: after a failed save, the next edit tries again', async () => {
    const deps = fakeDeps({ saveConfig: vi.fn(async (): Promise<string> => { throw new Error('read-only'); }) });
    const { api, destroy } = await loadedHarness(deps);
    await editAndWait(api, 'New');
    await editAndWait(api, 'Newer');
    expect(deps.saveConfig).toHaveBeenCalledTimes(2);
    destroy();
  });

});
