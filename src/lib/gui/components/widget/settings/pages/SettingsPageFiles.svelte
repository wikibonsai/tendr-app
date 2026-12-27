<script lang="ts">
  /**
   * The Files settings panel — untitled-doc naming, automatic tabs, and the
   * confirmation toggles. A SettingsModal per-page panel: styling comes from the
   * shared `.settings-content :global(...)` rules; mutates the settings `draft` in place.
   */
  import { CONFIRM_GROUPS } from '$lib/gui/interact/confirm';
  import { NAME_CONFLICT_DEFAULTS } from '$lib/gui/interact/name-conflict';
  import { DEL_DEST_OPTIONS } from '$lib/gui/interact/del-dest';

  interface Props {
    draft: Record<string, unknown>;
    /** whether the confirmation master toggle is off (greys the per-type rows). */
    globalConfirmsOff: boolean;
    /** the per-action confirmation labels, keyed by type. */
    confirmTypes: Record<string, string>;
  }
  let { draft, globalConfirmsOff, confirmTypes }: Props = $props();
</script>

<h2>Files</h2>
<p class="setting-description">How documents are handled.</p>

<div class="setting-row">
  <label for="emptyNameDefault">Name for untitled docs</label>
  <select id="emptyNameDefault"
    value={(draft.emptyNameDefault as string) ?? 'zettel'}
    onchange={(e) => { draft.emptyNameDefault = e.currentTarget.value; }}>
    <option value="zettel">zettel id (timestamp)</option>
    <option value="untitled">untitled</option>
  </select>
</div>
<p class="setting-description">When you create a doc without typing a name (and its doctype has no name pattern), generate this. Zettel ids are unique; “untitled” dedupes (untitled-1…).</p>

<h3 class="subhead">Automatic tabs</h3>
<p class="setting-description">Open and close tabs for you as files come and go.</p>

<div class="setting-row">
  <label for="autoOpenCreated">Auto-open created files</label>
  <input type="checkbox" class="toggle" id="autoOpenCreated"
    checked={draft.autoOpenCreated !== false}
    onchange={(e) => { draft.autoOpenCreated = e.currentTarget.checked; }} />
</div>
<p class="setting-description">When you create a file, open it right away. Whether it opens in the active tab or a new one follows your “Always open links in a new tab” setting (Links).</p>

<div class="setting-row">
  <label for="autoOpenJot">Auto-open jotted file</label>
  <input type="checkbox" class="toggle" id="autoOpenJot"
    checked={draft.autoOpenJot !== false}
    onchange={(e) => { draft.autoOpenJot = e.currentTarget.checked; }} />
</div>
<p class="setting-description">After a <code>jot</code>, open the note it landed in. Off keeps you where you are — quick capture without jumping away.</p>

<div class="setting-row">
  <label for="autoCloseDeleted">Auto-close deleted files</label>
  <input type="checkbox" class="toggle" id="autoCloseDeleted"
    checked={draft.autoCloseDeleted === true}
    onchange={(e) => { draft.autoCloseDeleted = e.currentTarget.checked; }} />
</div>
<p class="setting-description">When a file open in a tab is deleted, close its tab instead of leaving it behind the “deleted” banner. A tab with unsaved edits is kept so you can still save a copy.</p>

<h3 class="subhead">Confirmations</h3>
<p class="setting-description">Whether to ask before each action. Off = do it without asking (the affirmative choice). "Don't show this again" on a prompt turns that action off here.</p>

<div class="setting-row">
  <label for="confirm-master">Ask for confirmation</label>
  <input type="checkbox" class="toggle" id="confirm-master"
    checked={draft.confirmsEnabled !== false}
    onchange={(e) => { draft.confirmsEnabled = e.currentTarget.checked; }} />
</div>
<p class="setting-description">Master switch — when off, every confirmation below is skipped (actions run immediately).</p>

<div class="setting-row">
  <label for="nameConflictDefault">When a name is already in use</label>
  <select id="nameConflictDefault"
    value={(draft.nameConflictDefault as string) ?? 'ask'}
    onchange={(e) => { draft.nameConflictDefault = e.currentTarget.value; }}>
    {#each NAME_CONFLICT_DEFAULTS as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
</div>
<p class="setting-description">On create or rename, when another file already has that name. The confirmation switch above doesn't change this.</p>

<div class="setting-row">
  <label for="delDest">When a file is deleted</label>
  <select id="delDest"
    value={(draft.delDest as string) ?? 'trash'}
    onchange={(e) => { draft.delDest = e.currentTarget.value; }}>
    {#each DEL_DEST_OPTIONS as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
</div>
<p class="setting-description">Applies to every delete, including an overwrite. The trash can be undone; a permanent delete cannot.</p>

{#each CONFIRM_GROUPS as group (group.title)}
  <p class="confirm-group-label">{group.title}</p>
  {#each group.types.filter((t) => t in confirmTypes) as type (type)}
    <div class="setting-row" class:disabled={globalConfirmsOff}>
      <label for={`confirm-${type}`}>{confirmTypes[type]}</label>
      <input type="checkbox" class="toggle" id={`confirm-${type}`}
        disabled={globalConfirmsOff}
        checked={((draft.confirmPrompts as Record<string, boolean> | undefined)?.[type] !== false)
          && ((draft.confirmChoices as Record<string, string> | undefined)?.[type] === undefined)}
        onchange={(e) => {
          const show = e.currentTarget.checked;
          draft.confirmPrompts = { ...(draft.confirmPrompts as Record<string, boolean> ?? {}), [type]: show };
          // clear any legacy silenced bucket so it can't override the toggle
          if (draft.confirmChoices && (draft.confirmChoices as Record<string, string>)[type] !== undefined) {
            const next = { ...(draft.confirmChoices as Record<string, string>) };
            delete next[type];
            draft.confirmChoices = next;
          }
        }} />
    </div>
  {/each}
{/each}

<style>
  .confirm-group-label {
    margin: 10px 0 2px;
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--wb-accent-text-color);
  }
</style>
