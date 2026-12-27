<script lang="ts">
  /**
   * The Vault settings panel — the vault's name (the config.toml `[vault].name`), its
   * membership filter (`[vault].include` / `exclude`), and the change-vault action. Each
   * edit mutates the shared config draft in place → auto-saves. A SettingsModal per-page
   * panel; the config object + change-vault callback come in as props.
   *
   * This is the single home for every config.toml setting: the vault's own
   * [vault] fields (name / membership) plus the shared vault config (lint,
   * attributes, knowtree) rendered by ConfigSettings below. All of it lives in
   * the vault's config.toml and syncs across every WikiBonsai environment.
   */
  import { trug } from '@wikibonsai/synth-core';

  import ConfigSettings from '$lib/gui/components/widget/settings/ConfigSettings.svelte';
  import ConfigSyncBadge from '$lib/gui/components/element/ConfigSyncBadge.svelte';

  interface Props {
    /** the shared config.toml draft (mutated in place → auto-saves). */
    config: Record<string, unknown>;
    /** the settings draft (for the current vault path display). */
    draft: Record<string, unknown>;
    /** open the vault picker. */
    onChangeVault: () => void;
  }
  let { config, draft, onChangeVault }: Props = $props();

  // membership lists edited as one-pattern-per-line text. Local text holds in-progress
  // blank lines; trug.setFieldList trims + drops blanks so the saved config stays clean.
  let includeText: string = $state('');
  let excludeText: string = $state('');
  // seed the textareas ONCE when the draft first arrives. This effect reads `config` only
  // (never the textarea state), so it cannot self-feedback; `seeded` is a plain flag, not
  // reactive, so flipping it does not retrigger.
  let seeded: boolean = false;
  $effect(() => {
    const inc: string[] = trug.readFieldList('include', 'vault', config);
    const exc: string[] = trug.readFieldList('exclude', 'vault', config);
    if (!seeded && (inc.length > 0 || exc.length > 0)) {
      includeText = inc.join('\n');
      excludeText = exc.join('\n');
      seeded = true;
    }
  });
</script>

<h2 class="vault-title">Vault <ConfigSyncBadge /></h2>
<p class="setting-description">
  These settings live in your garden's <code>config.toml</code> at the vault root — shared
  across every WikiBonsai environment (CLI, editor, site) and synced live. Edits here
  auto-save to the file.
</p>

<!-- the vault's name IS the vault config.toml `[vault].name` (same value, synced +
     auto-saved). The rest of config.toml lives in the General tab. -->
<div class="setting-row">
  <label for="vault-name">Vault name</label>
  <input id="vault-name" type="text" spellcheck="false"
    value={trug.readField('name', 'vault', config)}
    oninput={(e) => trug.setField('name', e.currentTarget.value, 'vault', config)} />
</div>
<p class="setting-description">The garden's name — the config.toml <code>[vault].name</code>. Auto-saves.</p>

<h3 class="subhead">Membership</h3>
<p class="setting-description">
  Which files enter the vault (indexing, links, tree, search). One pattern per line — an
  exact path (<code>drafts/wip.md</code>), a folder (<code>drafts</code>), or a glob
  (<code>*.tmp.md</code>, <code>**/scratch.md</code>). <code>Include</code> re-admits a file
  that <code>Exclude</code> would drop. Leave both empty to keep everything.
</p>

<div class="setting-stack">
  <label for="vault-exclude">Exclude</label>
  <textarea id="vault-exclude" class="pattern-list" spellcheck="false" rows="3"
    placeholder={'drafts\n' + '*.tmp.md'}
    value={excludeText}
    oninput={(e) => { excludeText = e.currentTarget.value; trug.setFieldList('exclude', excludeText.split('\n'), 'vault', config); }}></textarea>
</div>

<div class="setting-stack">
  <label for="vault-include">Include</label>
  <textarea id="vault-include" class="pattern-list" spellcheck="false" rows="3"
    placeholder="drafts/keep.md"
    value={includeText}
    oninput={(e) => { includeText = e.currentTarget.value; trug.setFieldList('include', includeText.split('\n'), 'vault', config); }}></textarea>
</div>

<!-- the rest of the vault's shared config.toml (lint, attributes, knowtree) — same
     file, same auto-save draft as the [vault] fields above -->
<ConfigSettings />

<div class="setting-row vault-change-row">
  <label for="change-vault">Change vault</label>
  <div class="vault-change">
    <span class="path-value">{(draft.path as string | undefined) || '—'}</span>
    <button id="change-vault" class="btn-secondary" onclick={onChangeVault}>Select Vault</button>
  </div>
</div>

<style>
  /* a full-width labeled field (label above the control) for the multi-line pattern lists */
  .setting-stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 0;
  }

  .setting-stack label {
    font-size: 0.9em;
  }

  .pattern-list {
    width: 100%;
    box-sizing: border-box;
    padding: 6px 10px;
    background-color: var(--wb-box-background);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 4px;
    color: inherit;
    font-family: monospace;
    font-size: 0.85em;
    line-height: 1.5;
    resize: vertical;
  }

  .pattern-list:focus {
    outline: 1px solid var(--wb-hover-color);
    border-color: var(--wb-hover-color);
  }
</style>
