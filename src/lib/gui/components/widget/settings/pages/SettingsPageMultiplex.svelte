<script lang="ts">
  /**
   * The Multiplex settings panel — pane/focus-animation prefs. One of the SettingsModal
   * per-page panels; styling comes from the shared `.settings-content :global(...)` rules
   * in SettingsModal (panels render inside its .settings-content). Mutates the shared
   * settings `draft` in place + previews live; the modal owns commit/revert.
   */
  interface Props {
    draft: Record<string, unknown>;
  }
  let { draft }: Props = $props();
</script>

<h2>Multiplex</h2>
<p class="setting-description">Panes, focus animation, and layout behavior.</p>

<div class="setting-row">
  <label for="focus-runner">Focus runner</label>
  <input type="checkbox" class="toggle" id="focus-runner"
    checked={draft.focusRunner !== false}
    onchange={(e) => { draft.focusRunner = e.currentTarget.checked; }}>
</div>
<p class="setting-description">The light that runs the border of a pane when it takes focus (and pulses graph edges). Turn off to disable the animation.</p>
