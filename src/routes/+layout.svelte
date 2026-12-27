<script lang="ts">
  // ⓪ base reset — vendored Tailwind Preflight (formerly rented from the
  // cdn.tailwindcss.com <script>, which doesn't load in the webview; see
  // base.css). MUST be first so app chrome + component styles cascade over it.
  import '$lib/gui/styles/base.css';
  // ② app theming — generated --wb-syntax-* palette defaults (from palette.json)
  import '@wikibonsai/hue-styles/theme.css';
  // app-local (gui) — tendr theme + app chrome (override the defaults above)
  import '$lib/gui/styles/app.css';
  import '$lib/gui/styles/multiplex.css';
  import '$lib/gui/styles/rendered-md.css';
  // ① universal contract — canonical CAML attrbox internals + wikilink/embed styles
  import '@wikibonsai/hue-styles/contract/attrbox.css';
  import '@wikibonsai/hue-styles/contract/wikiref.css';

  import { onMount } from 'svelte';
  import { get } from 'svelte/store';

  import { tauriPlatform as platform, ipcCountsReader } from '$lib/host';
  import { initApp } from '$lib/gui/init';
  import type { AppServices } from '$lib/gui/init';
  import type * as synthesis from '@wikibonsai/synth-core';
  import { mountCloseGuard } from '$lib/gui/close-save';
  import { mountConsoleShortcut } from '$lib/gui/interact/console-shortcut';
  import { hotkeys, viewHotkeys } from '$lib/gui/interact/hotkeys';
  import { registerBuiltinTools } from '$lib/gui/tools/register';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import { applyDoctypeColorStyles, applyReftypeColorStyles } from '$lib/gui/doctype-colors';
  import ConfirmDialog from '$lib/gui/components/widget/ConfirmDialog.svelte';
  import ToastStack from '$lib/gui/components/widget/ToastStack.svelte';
  import HoverHost from '$lib/gui/components/element/HoverHost.svelte';

  interface Props {
    children?: import('svelte').Snippet;
  }

  let { children }: Props = $props();

  // composition root: initApp (gui/init) creates + cross-wires + context-registers
  // every service with the injected platform; layout owns only the LIFECYCLE — the
  // reactive $effect bridges and the window-scoped mounts below.
  const app: AppServices = initApp(platform, ipcCountsReader);
  const { documents, settings, vaultConfig, core, isDark, consoleOpen } = app;
  const synth: synthesis.Synth = core.synth;

  // the tool registry: registered before anything renders or reads it (hotkeys, the
  // hover service's gates, every route's views); it owns each view's hotkey + hover default
  registerBuiltinTools(core.toolAdapter);
  const tools: Tool[] = core.toolAdapter.getAll();
  hotkeys.define(viewHotkeys(tools));

  // app-close save contract (all routes, quit-from-zen included — see close-save.ts)
  onMount(() => mountCloseGuard(platform.window, (): Promise<void> => documents.flushAll()));

  // doctype + reftype color styles: global vars + class rules injected from the live
  // config (bodies in doctype-colors.ts); the slug sets track removals between runs.
  let prevDoctypeSlugs: Set<string> = new Set();
  $effect(() => {
    const _cfg = $vaultConfig;   // re-run when config (re)loads
    prevDoctypeSlugs = applyDoctypeColorStyles(
      synth.config.docTypeOpts() as Record<string, { color?: string }>,
      $isDark,                   // re-run on theme toggle — declared colors are nudged to the theme
      prevDoctypeSlugs,
    );
  });
  let prevReftypeSlugs: Set<string> = new Set();
  $effect(() => {
    const _cfg = $vaultConfig;   // re-run when config (re)loads
    prevReftypeSlugs = applyReftypeColorStyles(
      synth.config.attrTypeMap() as Record<string, { color?: string }>,
      prevReftypeSlugs,
    );
  });

  // console dock shortcut (debug on)
  onMount(() => mountConsoleShortcut((): Settings => get(settings) as Settings, consoleOpen));
</script>

{@render children?.()}

<!-- one confirmation modal for the whole app (delete, dup-create, unsaved-close, …) -->
<ConfirmDialog />

<!-- failures (a delete, a save, a config load) tell the user here, on every route -->
<ToastStack />

<!-- the single mounted host for link hover previews/hints (shared service above) -->
<HoverHost />
