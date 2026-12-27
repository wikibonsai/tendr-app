<script lang="ts">
  // Plugin settings panel for the Knowledge Tree view. The root + branch/leaf ROLE rows
  // edit config.toml [knowtree] / [knowtree.roles] via the shared config draft (same
  // values as the Vault tab — edits here reflect there and auto-save). The tool-settings
  // contract hands { draft, apply } (the APP settings draft); this panel is
  // config.toml-backed, so it ignores them.
  import { trug } from '@wikibonsai/synth-core';

  import { getConfigDraft, getVaultConfig, getSynth } from '$lib/gui/context';
  import ConfigSyncBadge from '$lib/gui/components/element/ConfigSyncBadge.svelte';

  const cfg = getConfigDraft();
  const vaultConfig = getVaultConfig();
  const synth = getSynth();
  // the shared config.toml draft (auto-saved upstream); mutate `config` in place.
  let config: Record<string, any> = $derived(cfg.config);
  let names: string[] = $derived.by(() => {
    void $vaultConfig; // refresh when the vault config (re)loads
    return Object.keys(synth.config.docTypeOpts());
  });
  let branchRole: string = $derived(trug.readField('branch', 'knowtree.roles', config) || 'index');
  let leafRole: string = $derived(trug.readField('leaf', 'knowtree.roles', config) || 'entry');
</script>

<!-- the tree's root index file ([knowtree].root, config.toml): the file the tree is built
     from. Shared with the Vault tab. -->
<h3 class="subhead">Structure <ConfigSyncBadge /></h3>
<div class="setting-row">
  <label for="st-root">Root filename</label>
  <input id="st-root" type="text" spellcheck="false"
    value={trug.readField('root', 'knowtree', config)}
    oninput={(e) => trug.setField('root', e.currentTarget.value, 'knowtree', config)} />
</div>
<p class="setting-description">The index file the tree is built from. Saved to config.toml.</p>

<!-- tree role → doctype mapping ([knowtree.roles], config.toml): branch docs seed the tree
     (its index nodes), leaf is the terminal-entry doctype. Shared with the Vault tab. -->
<h3 class="subhead">Roles <ConfigSyncBadge /></h3>
<div class="setting-row">
  <label for="st-branch-doctype">Branch doctype</label>
  <select id="st-branch-doctype" class="st-doctype-select" value={branchRole}
    onchange={(e) => trug.setField('branch', e.currentTarget.value, 'knowtree.roles', config)}>
    {#if !names.includes(branchRole)}<option value={branchRole}>{branchRole} (missing)</option>{/if}
    {#each names as name (name)}<option value={name}>{name}</option>{/each}
  </select>
</div>
<p class="setting-description">The doctype whose files seed the tree (its index / branch nodes). Saved to config.toml.</p>

<div class="setting-row">
  <label for="st-leaf-doctype">Leaf doctype</label>
  <select id="st-leaf-doctype" class="st-doctype-select" value={leafRole}
    onchange={(e) => trug.setField('leaf', e.currentTarget.value, 'knowtree.roles', config)}>
    {#if !names.includes(leafRole)}<option value={leafRole}>{leafRole} (missing)</option>{/if}
    {#each names as name (name)}<option value={name}>{name}</option>{/each}
  </select>
</div>
<p class="setting-description">The terminal-entry doctype. Saved to config.toml.</p>

<style>
  /* rows/descriptions ride SettingsModal's shared :global rules */
  /* dropdown visuals come from the global `select` rule in app.css; only width here */
  .st-doctype-select {
    min-width: 160px;
  }
</style>
