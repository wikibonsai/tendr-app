<script lang="ts">
  /**
   * The Tools settings panel — the enable/disable list for every registered tool. A
   * SettingsModal per-page panel; toggling persists to draft.tools + flips the tool
   * live via the injected setToolEnabled.
   */
  import type { Tool } from '$lib/gui/tools/tool-contract';

  interface Props {
    tools: Tool[];
    /** enable/disable a tool live (toolAdapter.setEnabled). */
    setToolEnabled: (id: string, enabled: boolean) => void;
    draft: Record<string, unknown>;
  }
  let { tools, setToolEnabled, draft }: Props = $props();
</script>

<h2>Tools</h2>

<p class="setting-description">Enable or disable tools. Disabled tools are hidden from the sidebar and their commands are inactive.</p>

{#each tools as tool (tool.id)}
  <div class="setting-row">
    <div class="tool-info">
      <!-- trusted: tool.icon = app-built ICONS.* constant, never note-derived -->
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <span class="tool-icon">{@html tool.icon}</span>
      <span class="tool-title">{tool.title}</span>
    </div>
    <input
      type="checkbox"
      class="toggle"
      checked={tool.enabled !== false}
      onchange={(e) => {
        setToolEnabled(tool.id, e.currentTarget.checked);
        // persist to the draft (auto-committed by the modal)
        if (!draft.tools) draft.tools = {};
        (draft.tools as Record<string, boolean>)[tool.id] = e.currentTarget.checked;
      }}
    />
  </div>
{/each}
