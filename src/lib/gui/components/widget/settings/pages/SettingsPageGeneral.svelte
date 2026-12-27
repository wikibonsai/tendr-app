<script lang="ts">
  /** The General settings landing — a short orientation blurb, plus the debug toggle
   *  (the console icon + dock). config.toml settings live in the Vault tab. A
   *  SettingsModal per-page panel; mutates the settings `draft` in place. */
  interface Props {
    draft: Record<string, unknown>;
  }
  let { draft }: Props = $props();
</script>

<h2>General</h2>
<p class="setting-description">
  These settings affect the general look, feel, and behavior across your vault within
  tendr-app.
</p>

<div class="setting-row">
  <label for="general-debug">Debug</label>
  <input type="checkbox" class="toggle" id="general-debug"
    checked={draft.debug === true}
    onchange={(e) => { draft.debug = e.currentTarget.checked; }} />
</div>
<p class="setting-description">Show the console icon and its log dock (⌘/Ctrl+Alt+D).</p>
