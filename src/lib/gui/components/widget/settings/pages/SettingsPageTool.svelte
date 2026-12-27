<script lang="ts">
  /**
   * The per-tool settings panel (a `tool:<id>` sub-tab) — the tool's own settings
   * component (if any) + a per-view Hover-preview toggle + its Hotkeys section. A
   * SettingsModal per-page panel; hasHover/hasHotkeys/globalHoverOff are resolved by
   * the host (which owns the hover-tool + hotkey-tool sets).
   */
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import HotkeysPanel from '$lib/gui/interact/hotkeys/HotkeysPanel.svelte';
  import { hoverViewGate } from '$lib/gui/interact/hover';

  interface Props {
    tool: Tool;
    hasHover: boolean;
    hasHotkeys: boolean;
    /** the global hover-preview master is off (greys the per-view toggle). */
    globalHoverOff: boolean;
    draft: Record<string, unknown>;
  }
  let { tool, hasHover, hasHotkeys, globalHoverOff, draft }: Props = $props();

  // plugin settings panels expect an apply() callback; the modal now auto-commits any
  // draft change, so this is a no-op (their draft mutations are saved regardless).
  const apply = (): void => {};

  let tid = $derived(tool.id);
  let Panel = $derived(tool.settingsComponent);
</script>

<h2>{tool.settingsTitle ?? tool.title}</h2>
{#if tool.descr}
  <p class="setting-description tool-tldr">{tool.descr}</p>
{/if}

{#if Panel}
  <!-- plugin settings panels receive the settings draft (mutate their own slice) +
       apply() for live preview; the modal's Save/revert flow commits/discards it -->
  <Panel draft={draft} {apply} />
{/if}

{#if hasHover}
  <h3 class="subhead">Hover</h3>
  <div class="setting-row">
    <label for="tool-hover">Hover preview</label>
    <input type="checkbox" class="toggle" id="tool-hover"
      disabled={globalHoverOff}
      checked={!globalHoverOff && hoverViewGate(draft as unknown as Settings, tool)}
      onchange={(e) => {
        if (!draft.views) draft.views = {};
        const v = draft.views as ViewSettings;
        if (!v.hover) v.hover = {};
        v.hover[tid] = e.currentTarget.checked;
      }}>
  </div>
  <p class="setting-description">
    {#if globalHoverOff}
      Turn on Hover preview under Links to enable per-view previews.
    {:else}
      Show a preview card when hovering links in this view.
    {/if}
  </p>
{/if}

{#if hasHotkeys}
  <h3 class="subhead">Hotkeys</h3>
  <HotkeysPanel toolId={tid} {draft} />
{/if}

{#if !Panel && !hasHover && !hasHotkeys}
  <p class="setting-description">No settings for this tool yet.</p>
{/if}
