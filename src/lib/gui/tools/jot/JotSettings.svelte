<script lang="ts">
  /**
   * Settings panel for the Jot tool — the `[jot]` config.toml fields (target / inbox / prefix /
   * bullet / pad), edited on the shared config draft via getConfigDraft (same as the General tab,
   * auto-saved upstream). The tool-settings contract hands { draft, apply } (the APP settings
   * draft), but jot is config.toml-backed, so this panel ignores them.
   */
  import { trug } from '@wikibonsai/synth-core';

  import { getConfigDraft } from '$lib/gui/context';
  import ConfigSyncBadge from '$lib/gui/components/element/ConfigSyncBadge.svelte';

  const cfg = getConfigDraft();
  let config: Record<string, any> = $derived(cfg.config);
</script>

<p class="setting-description">
  <ConfigSyncBadge /> Quick capture via the wizard (<code>jot &lt;text&gt;</code>) or the sidebar
  button. An untargeted jot lands in the catch-all below; each line is
  <code>&lt;bullet&gt; &lt;prefix&gt; &lt;text&gt;</code>. These are <code>[jot]</code> config.toml
  settings — shared with the Vault tab and synced across every WikiBonsai environment.
</p>

<div class="setting-row">
  <label for="jot-target">Catch-all target</label>
  <select id="jot-target" value={trug.readField('target', 'jot', config) || 'inbox'}
    onchange={(e) => trug.setField('target', e.currentTarget.value, 'jot', config)}>
    {#each trug.JOT_TARGETS as o (o)}<option value={o}>{o}</option>{/each}
  </select>
</div>
<p class="setting-description">Where <code>jot &lt;text&gt;</code> lands: the inbox file, or today's daily note.</p>

<div class="setting-row">
  <label for="jot-inbox">Inbox note</label>
  <input id="jot-inbox" type="text" spellcheck="false"
    value={trug.readField('inbox', 'jot', config) || '_jot'}
    oninput={(e) => trug.setField('inbox', e.currentTarget.value, 'jot', config)} />
</div>
<div class="setting-row">
  <label for="jot-prefix">Marker prefix</label>
  <input id="jot-prefix" type="text" spellcheck="false"
    value={trug.readField('prefix', 'jot', config)}
    oninput={(e) => trug.setField('prefix', e.currentTarget.value, 'jot', config)} />
</div>
<p class="setting-description">Prepended after the bullet for findability (try <code>#jot</code> for Tags-view filtering).</p>

<div class="setting-row">
  <label for="jot-bullet">Bullet</label>
  <input type="checkbox" class="toggle" id="jot-bullet"
    checked={trug.readFieldBool('bullet', true, 'jot', config)}
    onchange={(e) => trug.setFieldBool('bullet', e.currentTarget.checked, 'jot', config)} />
</div>
<div class="setting-row">
  <label for="jot-pad">Pad blank line</label>
  <input type="checkbox" class="toggle" id="jot-pad"
    checked={trug.readFieldBool('pad', true, 'jot', config)}
    onchange={(e) => trug.setFieldBool('pad', e.currentTarget.checked, 'jot', config)} />
</div>

<!-- rows/descriptions ride SettingsModal's shared :global .setting-row/.setting-description rules -->
