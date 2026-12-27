<script lang="ts">
  /** The Appearance settings panel — theme + visual prefs. A SettingsModal per-page panel. */
  import Theme from '$lib/gui/components/element/Theme.svelte';
  import type { Writable } from 'svelte/store';
  import { getTheme } from '$lib/gui/context';
  import { LOOKS, resolveLook } from '$lib/gui/state/look';
  import type { Look } from '$lib/gui/state/look';

  interface Props {
    /** the settings draft (auto-committed by the modal host). */
    draft: Record<string, unknown>;
  }

  let { draft }: Props = $props();

  const theme: Writable<string> = getTheme();

  // before a CUSTOM accent is chosen, the picker reflects the active THEME's accent
  // (--wb-accent) — teal on day-garden, gold on dark-forest, etc. — not a hardcoded
  // brand green. Re-read when the theme changes (getComputedStyle isn't reactive).
  // the look (vs the color theme); the auto-commit pushes it to settings, where +page applies it
  const LOOK_LABELS: Record<Look, string> = { classic: 'Classic', islands: 'Islands' };
  const currentLook: Look = $derived(resolveLook(draft.look).look);

  const themeAccent = $derived.by((): string => {
    void $theme;
    if (typeof document === 'undefined') return '#22c55e';
    return getComputedStyle(document.documentElement).getPropertyValue('--wb-accent').trim() || '#22c55e';
  });
</script>

<h2>Appearance</h2>
<p class="setting-description">Theme and visual preferences for the app.</p>

<div class="setting-row">
  <label for="themeSelect">Theme</label>
  <Theme />
</div>

<div class="setting-row">
  <label for="look-select">Look</label>
  <select id="look-select"
          class="look-select"
          value={currentLook}
          onchange={(e) => { draft.look = e.currentTarget.value as Look; }}>
    {#each LOOKS as id (id)}
      <option value={id}>{LOOK_LABELS[id]}</option>
    {/each}
  </select>
</div>

<div class="setting-row">
  <label for="accent-color">Accent color</label>
  <div class="accent-controls">
    {#if draft.accent}
      <button class="btn-secondary" onclick={() => { draft.accent = undefined; }}>Reset</button>
    {/if}
    <input
      id="accent-color"
      class="accent-input"
      type="color"
      value={(draft.accent as string) ?? themeAccent}
      oninput={(e) => { draft.accent = e.currentTarget.value; }}
    />
  </div>
</div>

<style>
  /* matches the Theme select */
  .look-select {
    font-size: 0.9em;
    padding: 4px 8px;
    border-radius: 4px;
    background-color: var(--wb-box-background);
    border: 1px solid var(--wb-accent-color-dark);
    color: inherit;
    cursor: pointer;
  }

  .accent-controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  /* a circular swatch — the native picker opens on click. WebKit wraps the
     swatch in its own padded box, so both inner parts need the radius too. */
  .accent-input {
    width: 28px;
    height: 28px;
    padding: 2px;
    background: var(--wb-textbox-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 50%;
    cursor: pointer;
  }
  .accent-input::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .accent-input::-webkit-color-swatch {
    border: none;
    border-radius: 50%;
  }
</style>
