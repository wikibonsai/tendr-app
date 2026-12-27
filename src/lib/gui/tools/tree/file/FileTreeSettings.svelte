<script lang="ts">
  // Plugin settings panel for the File Tree view. Receives the settings draft
  // (mutate its slice) + apply() for live preview; the modal's Save/revert commits it.
  interface Props {
    draft: Settings;
    apply: () => void;
  }
  let { draft, apply }: Props = $props();
</script>

<div class="setting-row">
  <label for="fe-show-hidden">Show files outside the vault</label>
  <input type="checkbox" class="toggle" id="fe-show-hidden"
    bind:checked={draft.showHiddenFiles} onchange={apply} />
</div>
<p class="setting-description">Show the files your vault config leaves out, such as dotfiles and node_modules, marked as excluded or hidden.</p>

<!-- row/description styling comes from SettingsModal's shared
     .settings-content :global(.setting-row/.setting-description) rules -->
