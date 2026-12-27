<script lang="ts">
  // Settings panel for the Daily Note tool: bind the doctype the calendar button
  // uses. Receives the settings draft (mutate its slice) + apply() for live
  // preview; the modal's Save/revert commits it.
  import { getVaultConfig, getSynth } from '$lib/gui/context';
  import { DEFAULT_DAILY_DOCTYPE } from '$lib/gui/tools/daily/daily';

  interface Props {
    draft: Settings;
    apply: () => void;
  }
  let { draft, apply }: Props = $props();

  const vaultConfig = getVaultConfig();
  const synth = getSynth();

  let value: string = $derived(
    ((draft.dailyNote ?? {}) as DailyNoteSettings).doctype || DEFAULT_DAILY_DOCTYPE);
  let names: string[] = $derived.by(() => {
    void $vaultConfig; // refresh when the vault config (re)loads
    return Object.keys(synth.config.docTypeOpts());
  });
</script>

<p class="setting-description">
  The calendar button opens today's note, creating it if needed. The date
  (YYYY-MM-DD) is the note's base name; the doctype below supplies its home path,
  filename affixes, attr schema, and template.
</p>

<div class="setting-row">
  <label for="daily-doctype">Doctype</label>
  <select id="daily-doctype" class="daily-doctype-select"
    {value}
    onchange={(e) => {
      if (!draft.dailyNote) draft.dailyNote = {};
      (draft.dailyNote as DailyNoteSettings).doctype = e.currentTarget.value;
      apply();
    }}>
    {#if !names.includes(value)}
      <option value={value}>{value} (missing)</option>
    {/if}
    {#each names as name (name)}
      <option value={name}>{name}</option>
    {/each}
  </select>
</div>
{#if !names.includes(value)}
  <p class="setting-description setting-warning">
    "{value}" is not in this vault's t.doc.toml — the calendar button will fail
    until it exists (or pick another doctype).
  </p>
{/if}

<style>
  /* rows/descriptions ride SettingsModal's shared :global rules */
  .setting-warning {
    color: var(--wb-view-zombie, #c66);
  }
  /* dropdown visuals come from the global `select` rule in app.css; only width here */
  .daily-doctype-select {
    min-width: 160px;
  }
</style>
