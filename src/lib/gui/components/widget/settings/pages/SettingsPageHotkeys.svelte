<script lang="ts">
  /** The Hotkeys settings panel — the keybinding list/rebind UI. A SettingsModal
   *  per-page panel (HotkeysPanel is self-contained). */
  import HotkeysPanel from '$lib/gui/interact/hotkeys/HotkeysPanel.svelte';

  interface Props {
    draft: Record<string, unknown>;
  }
  let { draft }: Props = $props();
</script>

<h2>Hotkeys</h2>
<p class="setting-description">View and rebind keyboard shortcuts.</p>
<HotkeysPanel {draft} />
