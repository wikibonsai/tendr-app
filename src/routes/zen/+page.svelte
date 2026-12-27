<script lang='ts'>
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/stores';
  import { ROUTE_ROOT } from '$lib/const';
  import { getDocuments, getToolAdapter, getFocusItem, getPlatform, getSettings, getFileOps, getToasts } from '$lib/gui/context';
  import { closeGuardDocs, saveTab } from '$lib/gui/close-tab';
  import { hotkeys, matchesEvent } from '$lib/gui/interact/hotkeys';
  import { resolveZenView } from '$lib/gui/zen';
  import ToolHost from '$lib/gui/tools/ToolHost.svelte';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import WindowAppIcon from '$lib/gui/components/icons/WindowAppIcon.svelte';

  const documents = getDocuments();
  const toolAdapter = getToolAdapter();
  const { focusItemId } = getFocusItem();
  const platform = getPlatform();
  const settings = getSettings();
  const fileOps = getFileOps();
  const toasts = getToasts();

  // which zen tool the ?view= param names (default Editor)
  let zenTool: Tool = $derived(resolveZenView($page.url.searchParams.get('view'), toolAdapter.getAll()));

  // zen has no global key handler of its own (the multiplex page's
  // svelte:window listener is unmounted here) — wire up the shortcuts that must
  // keep working: back to multiplex, and SAVE. Without the save binding, Cmd+S in
  // zen silently did nothing, so a whole zen session's edits sat unsaved (and were
  // then vulnerable on the return to multiplex — see documents.load's dirty guard).
  function handleZenKeydown(event: KeyboardEvent): void {
    if (matchesEvent(event, hotkeys.getKey('global.multiplexMode'))) {
      event.preventDefault();
      goto(resolve(ROUTE_ROOT));
      return;
    }
    if (matchesEvent(event, hotkeys.getKey('global.save'))) {
      event.preventDefault();
      // a tab flagged deleted saves a copy (close-tab.ts saveTab); a copy that cannot land is told to the user
      void saveTab($focusItemId, closeGuardDocs(documents), platform, { root: $settings.path, create: fileOps.create })
        .catch((error: unknown): void => { toasts.fail('Could not save the copy', error); });
    }
  }
</script>

<svelte:window onkeydown={handleZenKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="window-app-icon img-btn" onclick={() => goto(resolve(ROUTE_ROOT))} title="Exit zen mode">
  <WindowAppIcon />
</span>
<div class="zen">
  <ToolHost tool={zenTool} itemId={$focusItemId} zen={true} />
</div>

<style>
  .window-app-icon {
    position: fixed;
    top: 0;
    left: 0;
    z-index: var(--z-sticky);   /* window chrome above the editor's overlay tools */
    height: 16px;
    width: 16px;
    padding: 0.5rem;
  }

  .zen {
    height: 100vh;
    width: 100vw;
  }

  /* zen: cap the editor text body to a comfortable reading column (~800px) and
     center it horizontally, while the line-number gutter stays pinned to the far
     left of the screen. auto side margins (not justify-content) center only
     .cm-content: max-width stops it filling the row, and the leftover space is
     split evenly on each side — the gutter, a separate flex item, stays flush-left.
     fully global (no scoping hash, no CM rebuild): matches the live CodeMirror
     DOM directly and only bites on the zen route, where the `.zen` wrapper lives. */
  :global(.zen .cm-content) {
    max-width: 800px;
    margin-left: auto;
    margin-right: auto;
  }

  /* zen: no line numbers — hide the whole gutter. the text column stays centered
     via .cm-content's auto margins (the gutter was a separate flex item). */
  :global(.zen .cm-gutters) {
    display: none;
  }
</style>
