<script lang="ts">
  // Plugin settings panel for the Editor view. Receives the settings draft
  // (mutate its slice) + apply() for live preview; the modal's Save/revert commits it.
  import { autoSaveOn } from '$lib/gui/state/documents';

  interface Props {
    draft: Settings;
    apply: () => void;
  }
  let { draft, apply }: Props = $props();
</script>

<h3 class="subhead">Behavior</h3>

<div class="setting-row">
  <label for="ed-auto-save">Auto save</label>
  <input type="checkbox" class="toggle" id="ed-auto-save"
    checked={autoSaveOn(draft)}
    onchange={(e) => { draft.autoSave = e.currentTarget.checked; apply(); }} />
</div>

<div class="setting-row">
  <label for="ed-default-mode">Default mode</label>
  <select id="ed-default-mode"
    value={draft.editorMode ?? (draft.livePreview === false ? 'edit' : 'live')}
    onchange={(e) => { draft.editorMode = e.currentTarget.value as 'edit' | 'live' | 'preview'; apply(); }}>
    <option value="edit">✏️ Edit</option>
    <option value="live">👁 Live</option>
    <option value="preview">📖 Preview</option>
  </select>
</div>

<div class="setting-row">
  <label for="ed-close-brackets">Auto-close brackets</label>
  <input type="checkbox" class="toggle" id="ed-close-brackets"
    checked={draft.closeBrackets !== false}
    onchange={(e) => { draft.closeBrackets = e.currentTarget.checked; apply(); }} />
</div>

<h3 class="subhead">Display</h3>

<div class="setting-row">
  <label for="ed-line-numbers">Show line numbers</label>
  <input type="checkbox" class="toggle" id="ed-line-numbers"
    checked={draft.showLineNumbers !== false}
    onchange={(e) => { draft.showLineNumbers = e.currentTarget.checked; apply(); }} />
</div>

<div class="setting-row">
  <label for="ed-minimap">Show minimap</label>
  <input type="checkbox" class="toggle" id="ed-minimap"
    checked={draft.showMinimap !== false}
    onchange={(e) => { draft.showMinimap = e.currentTarget.checked; apply(); }} />
</div>

<div class="setting-row">
  <label for="ed-fold-gutter">Show fold gutter</label>
  <input type="checkbox" class="toggle" id="ed-fold-gutter"
    checked={draft.showFoldGutter !== false}
    onchange={(e) => { draft.showFoldGutter = e.currentTarget.checked; apply(); }} />
</div>

<div class="setting-row">
  <label for="ed-show-whitespace">Show whitespace</label>
  <input type="checkbox" class="toggle" id="ed-show-whitespace"
    checked={draft.showWhitespace === true}
    onchange={(e) => { draft.showWhitespace = e.currentTarget.checked; apply(); }} />
</div>

<h3 class="subhead">Formatting hotkeys</h3>

<div class="setting-row">
  <label for="ed-bold-style">Bold (⌘B)</label>
  <select id="ed-bold-style"
    value={draft.boldStyle === 'underscore' ? 'underscore' : 'star'}
    onchange={(e) => { draft.boldStyle = e.currentTarget.value as 'star' | 'underscore'; apply(); }}>
    <option value="star">Asterisks (**)</option>
    <option value="underscore">Underscores (__)</option>
  </select>
</div>

<div class="setting-row">
  <label for="ed-italic-style">Italic (⌘I)</label>
  <select id="ed-italic-style"
    value={draft.italicStyle === 'underscore' ? 'underscore' : 'star'}
    onchange={(e) => { draft.italicStyle = e.currentTarget.value as 'star' | 'underscore'; apply(); }}>
    <option value="star">Asterisk (*)</option>
    <option value="underscore">Underscore (_)</option>
  </select>
</div>

<style>
  .subhead {
    margin: 18px 0 8px;
    font-size: 0.95em;
    font-weight: 600;
    color: var(--wb-text-color);
  }
  .subhead:first-child {
    margin-top: 0;
  }
</style>
