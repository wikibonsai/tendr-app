<script lang='ts'>
  import palette from '@wikibonsai/hue-styles/palette.json';

import type { Readable, Writable } from 'svelte/store';
import { paintTheme } from '$lib/gui/state/theme-paint';
import { getSettings, getTheme, getIsDark } from '$lib/gui/context';

  const settings = getSettings();
  const theme: Writable<string> = getTheme();
  const isDark: Readable<boolean> = getIsDark();

  // theme registry — single source of truth (@wikibonsai/hue-styles/palette.json).
  // add a theme there (+ its tokens in app.css) and it appears here automatically.
  type ThemeMeta = { label: string; icon: string; dark: boolean };
  const themes = palette.themes as Record<string, ThemeMeta>;
  const order: string[] = Object.keys(themes);

  // Initialize from the theme ACTUALLY applied to the page — the `data-theme`
  // attribute on <html>, which +page.svelte resolves (saved → OS pref) and sets once
  // at startup. Writes happen ONLY in cycleTheme (user action): an always-on effect
  // that pushed `current` onto the live theme also READ $settings — so every later
  // settings store bump (load() finishing, hotkey/tool saves, modal edits) re-ran it
  // and re-asserted a possibly-stale `current`, randomly flipping the theme.
  function appliedTheme(): string {
    if (typeof document !== 'undefined') {
      const attr: string | null = document.documentElement.getAttribute('data-theme');
      if (attr && themes[attr]) return attr;
    }
    if ($settings.theme && themes[$settings.theme]) return $settings.theme;
    return palette.default as string;
  }
  let current = $state<string>(appliedTheme());

  // follow EXTERNAL theme resolution — the `theme` store is the live signal
  // (+page.svelte's load() sets it after resolving saved → OS pref), so the
  // control tracks without ever writing back outside a user action.
  $effect(() => {
    const t: string = $theme;
    if (t && themes[t] && t !== current) current = t;
  });

  function applyTheme(id: string): void {
    current = id;
    paintTheme(document.documentElement, id);
    $theme = id;
    $settings.theme = id;
  }

  // favicon is keyed to the light/dark family (named themes share the two icons)
  let favicon = $derived(`/favicon-${$isDark ? 'dark' : 'light'}.png`);
  function createFaviconLink(): HTMLLinkElement {
    const link: HTMLLinkElement = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
    return link;
  }
  $effect(() => {
    if (typeof window === 'undefined') return;
    const link: HTMLLinkElement = document.querySelector("[rel='icon']") || createFaviconLink();
    link.href = favicon;
  });
</script>

<select id="themeSelect" class="theme-select"
        value={current}
        onchange={(e) => applyTheme(e.currentTarget.value)}>
  {#each order as id (id)}
    <option value={id}>{themes[id].icon} {themes[id].label}</option>
  {/each}
</select>

<style>
  .theme-select {
    font-size: 0.9em;
    padding: 4px 8px;
    border-radius: 4px;
    background-color: var(--wb-box-background);
    border: 1px solid var(--wb-accent-color-dark);
    color: inherit;
    cursor: pointer;
  }
</style>
