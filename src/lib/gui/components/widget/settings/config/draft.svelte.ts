/**
 * config.toml draft composable, extracted from SettingsModal.svelte — the single
 * editable copy of the vault's config the settings panels share (via the TRUG_CONFIG
 * context) and one debounced auto-save persists. Owns the draft `$state`, the derived
 * `dirty` flag, load/save, and the debounced auto-save; the I/O is injected so the
 * state machine is testable.
 *
 * The host still owns setContext(CTX.CONFIG_DRAFT, draft.context) and calls
 * autosave() during its init, since both need component context
 */
import type * as synthesis from '@wikibonsai/synth-core';

import { untrack } from 'svelte';

import { createDebounced, type Debounced } from '$lib/gui/reactive/debounced';
import { log } from '$lib/system/logger';

const clog = log.scope('config');

export interface ConfigDraftDeps {
  /** the current vault path ('' = none → load errors) */
  getVaultPath: () => string;
  /** locate + parse the vault's config file into an editable draft */
  loadConfig: (vault: string) => Promise<synthesis.LoadedConfig>;
  /**
   * write the draft back to its file, PATCHING the original text (so comments / order / the
   * `# [TODO]` scratch survive); returns the text actually written — the new "original" the
   * next save patches against
   */
  saveConfig: (filePath: string, config: synthesis.ConfigObj, format: synthesis.ConfigFmt, original: string) => Promise<string>;
  /** reflect a saved config in the running app (reload + rescan when the tree moved) */
  reloadVaultConfig: (vault: string) => Promise<void>;
}

/** settings-editor lifecycle status for the config draft */
export type ConfigStatus = 'loading' | 'idle' | 'missing' | 'saving' | 'saved' | 'error';

/**
 * the read-only draft view the settings panels share
 * over context (panels mutate `.config` in place)
 */
export interface ConfigDraftView {
  readonly config: synthesis.ConfigObj;
  readonly status: ConfigStatus;
  readonly format: synthesis.ConfigFmt;
  readonly dirty: boolean;
}

export interface ConfigDraft {
  readonly config: synthesis.ConfigObj;
  readonly status: ConfigStatus;
  readonly format: synthesis.ConfigFmt;
  readonly dirty: boolean;
  /** read-only view for the TRUG_CONFIG context (panels mutate `.config` in place) */
  readonly context: ConfigDraftView;
  load(): Promise<void>;
  save(): Promise<void>;
  /**
   * debounce a save whenever the draft is dirty; call during component init (it owns an $effect)
   */
  autosave(ms: number): void;
}

export function createConfigDraft(deps: ConfigDraftDeps): ConfigDraft {
  let config: synthesis.ConfigObj = $state({});
  let format: synthesis.ConfigFmt = $state('toml');
  let filePath: string = $state('');
  let original: string = $state('{}');
  // the raw file text as loaded/last-written — the comment-preserving save patches THIS
  let text: string = $state('');
  let status: ConfigStatus = $state('loading');
  const json: string = $derived(JSON.stringify(config));
  const dirty: boolean = $derived(json !== original);

  async function load(): Promise<void> {
    status = 'loading';
    const vault: string = deps.getVaultPath();
    if (!vault) { status = 'error'; return; }
    try {
      const r: synthesis.LoadedConfig = await deps.loadConfig(vault);
      config = r.config;
      format = r.format;
      filePath = r.filePath;
      text = r.text;
      original = JSON.stringify(config);
      status = r.status;
    } catch (e) {
      clog.error('load failed:', e);
      status = 'error';
    }
  }

  async function save(): Promise<void> {
    if (!filePath) return;
    status = 'saving';
    try {
      const vault: string = deps.getVaultPath();
      // patch against the current text; the written output becomes the next save's baseline
      text = await deps.saveConfig(filePath, config, format, text);
      original = JSON.stringify(config);
      await deps.reloadVaultConfig(vault); // reflect changes in the running app
      status = 'saved';
    } catch (e) {
      clog.error('save failed:', e);
      status = 'error';
    }
  }

  function autosave(ms: number): void {
    const debounced: Debounced = createDebounced(ms);
    // reruns on edits only: status stays untracked, so a failed save waits for the next edit
    $effect(() => {
      void json;
      if (!dirty || untrack(() => status) === 'loading') return;
      debounced.schedule(() => save());
      return debounced.cancel;
    });
  }

  // read-only view handed to child panels; they mutate `.config` in place
  const context: ConfigDraftView = {
    get config() { return config; },
    get status() { return status; },
    get format() { return format; },
    get dirty() { return dirty; },
  };

  return {
    get config() { return config; },
    get status() { return status; },
    get format() { return format; },
    get dirty() { return dirty; },
    context,
    load,
    save,
    autosave,
  };
}
