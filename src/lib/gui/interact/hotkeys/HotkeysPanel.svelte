<script lang='ts'>
  import { hotkeys, eventToCombo, formatCombo, isRecording } from './store';
  import type { Hotkey, HotkeyGroup } from './types';
  import EditIcon from '$lib/gui/components/icons/EditIcon.svelte';
  import CloseIcon from '$lib/gui/components/icons/CloseIcon.svelte';

  interface Props {
    /** When set, show only this tool's bindings, flat (no Global/Editor grouping).
     *  Edits go to the same store, so they stay in sync with the main Hotkeys tab. */
    toolId?: string;
    /** the settings draft the modal commits and saves: each rebind lands the custom bindings on draft.hotkeys */
    draft: Record<string, unknown>;
  }
  let { toolId, draft }: Props = $props();

  let recordingId: string | null = $state(null);
  let recordedCombo: string | null = $state(null);
  let conflict: string | null = $state(null);

  function startRecording(id: string): void {
    recordingId = id;
    recordedCombo = null;
    conflict = null;
    $isRecording = true;
  }

  function cancelRecording(): void {
    recordingId = null;
    recordedCombo = null;
    conflict = null;
    $isRecording = false;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!recordingId) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    if (event.key === 'Escape') {
      cancelRecording();
      return;
    }

    const combo: string | null = eventToCombo(event);
    if (!combo) return; // lone modifier

    recordedCombo = combo;
    const conflictId: string | null = hotkeys.findConflict(recordingId, combo);
    if (conflictId) {
      const bindings: Hotkey[] = $hotkeys;
      conflict = bindings.find(b => b.id === conflictId)?.label || conflictId;
    } else {
      conflict = null;
    }
  }

  function confirmRecording(): void {
    if (recordingId && recordedCombo) {
      hotkeys.setKey(recordingId, recordedCombo);
      draft.hotkeys = hotkeys.serialize();
    }
    cancelRecording();
  }

  function resetBinding(id: string): void {
    hotkeys.resetKey(id);
    draft.hotkeys = hotkeys.serialize();
  }

  function resetAll(): void {
    hotkeys.resetAll();
    draft.hotkeys = hotkeys.serialize();
  }

  // main mode: bindings bucketed by display group, in a fixed section order
  const GROUP_ORDER: { id: HotkeyGroup; title: string }[] = [
    { id: 'app',       title: 'App' },
    { id: 'file',      title: 'File' },
    { id: 'search',    title: 'Search' },
    { id: 'editor',    title: 'Editor' },
    { id: 'multiplex', title: 'Multiplex' },
    { id: 'view',      title: 'Jump to View' },
  ];
  // obsidian-style filter at the top of the menu: narrow by command name (label)
  let hotkeyFilter: string = $state('');
  let groupedSections = $derived.by(() => {
    const q: string = hotkeyFilter.trim().toLowerCase();
    const byGroup: Record<string, Hotkey[]> = {};
    for (const b of $hotkeys) {
      if (q && !b.label.toLowerCase().includes(q)) continue;
      (byGroup[b.group] ??= []).push(b);
    }
    return GROUP_ORDER
      .filter(g => byGroup[g.id]?.length)
      .map(g => ({ title: g.title, id: g.id, bindings: byGroup[g.id] }));
  });
  // per-tool mode: this tool's bindings, flat
  let toolBindings = $derived(toolId ? $hotkeys.filter(b => b.tool === toolId) : []);

  // build a map of conflicts: id → list of conflicting binding labels
  let conflicts = $derived.by(() => {
    const map: Record<string, string[]> = {};
    const bindings = $hotkeys;
    for (const binding of bindings) {
      if (!binding.enabled || !binding.key) continue;   // unbound (blank) = no conflict
      const others = bindings.filter(
        b => b.id !== binding.id && b.enabled && b.key && b.key === binding.key
      );
      if (others.length > 0) {
        map[binding.id] = others.map(b => b.label);
      }
    }
    return map;
  });

  const defaults: Record<string, string> = {};
  for (const b of hotkeys.getDefaults()) {
    defaults[b.id] = b.key;
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet bindingRow(binding: Hotkey)}
  {@const hasConflict = conflicts[binding.id]}
  <div class="binding-row" class:has-conflict={hasConflict}>
    <span class="binding-label">{binding.label}</span>
    <div class="binding-key-area">
      {#if recordingId === binding.id}
        <span class="key-cell recording">
          {recordedCombo ? formatCombo(recordedCombo) : 'Press a key combo…'}
        </span>
        {#if conflict}
          <span class="conflict-warning">Conflicts with: {conflict}</span>
        {/if}
        <button class="icon-btn confirm" onclick={confirmRecording} disabled={!recordedCombo} title="Save hotkey" aria-label="Save hotkey">
          <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 32 32"><path fill="currentColor" d="M13 24l-9-9l1.414-1.414L13 21.171L26.586 7.586L28 9z"/></svg>
        </button>
        <button class="close-x hk-cancel" onclick={cancelRecording} title="Cancel" aria-label="Cancel">
          <CloseIcon />
        </button>
      {:else}
        <!-- the combo cell + an edit (pencil) affordance to its right, à la Obsidian.
             the cell is also clickable, so either target starts recording. -->
        <button class="key-cell" class:conflict={hasConflict} class:unset={!binding.key} onclick={() => startRecording(binding.id)}>
          {binding.key ? formatCombo(binding.key) : 'Unset'}
        </button>
        {#if hasConflict}
          <span class="conflict-label" title={`Conflicts with: ${hasConflict.join(', ')}`}>
            conflict: {hasConflict.join(', ')}
          </span>
        {/if}
        <button class="icon-btn edit" onclick={() => startRecording(binding.id)} title="Edit hotkey" aria-label="Edit hotkey">
          <EditIcon />
        </button>
        {#if binding.key !== defaults[binding.id]}
          <button class="icon-btn reset" onclick={() => resetBinding(binding.id)} title="Reset to default ({defaults[binding.id] ? formatCombo(defaults[binding.id]) : 'Unset'})" aria-label="Reset to default">
            <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 32 32"><path fill="currentColor" d="M18 28A12 12 0 1 0 6 16v6.2l-3.6-3.6L1 20l6 6l6-6l-1.4-1.4L8 22.2V16a10 10 0 1 1 10 10Z"/></svg>
          </button>
        {/if}
      {/if}
    </div>
  </div>
{/snippet}

<div class="hotkeys-panel">
  {#if toolId}
    <!-- per-tool: flat list, no grouping (synced with the main Hotkeys tab) -->
    {#if toolBindings.length === 0}
      <p class="empty">No hotkeys for this tool.</p>
    {:else}
      {#each toolBindings as binding (binding.id)}
        {@render bindingRow(binding)}
      {/each}
    {/if}
  {:else}
    <div class="section-header">
      <h3>Hotkeys</h3>
      <button class="btn-reset-all" onclick={resetAll}>Reset All</button>
    </div>

    <input
      class="hotkey-filter"
      type="text"
      placeholder="Filter hotkeys…"
      aria-label="Filter hotkeys"
      bind:value={hotkeyFilter}
    />

    {#each groupedSections as section (section.id)}
      <div class="section">
        <h4>{section.title}</h4>
        {#each section.bindings as binding (binding.id)}
          {@render bindingRow(binding)}
        {/each}
      </div>
    {/each}
    {#if groupedSections.length === 0}
      <p class="empty">No hotkeys match “{hotkeyFilter}”.</p>
    {/if}
  {/if}
</div>

<style>
  .hotkeys-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .empty {
    font-size: 0.85em;
    color: var(--wb-accent-text-color);
    margin: 0;
  }

  .section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .section-header h3 {
    margin: 0;
    font-size: 1em;
    font-weight: 600;
  }

  /* match the search/context search bar (.search-input) exactly */
  .hotkey-filter {
    width: 100%;
    box-sizing: border-box;
    padding: 4px 8px;
    height: 30px;
    font-size: 13px;
    background: var(--wb-textbox-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    outline: none;
  }

  .hotkey-filter:focus {
    border-color: var(--wb-hover-color);
  }

  .section {
    margin-bottom: 8px;
  }

  .section h4 {
    margin: 0 0 6px;
    font-size: 0.8em;
    font-weight: 600;
    color: var(--wb-accent-text-color);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .binding-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 0;
    border-bottom: 1px solid var(--wb-accent-color-light);
  }

  .binding-label {
    font-size: 0.9em;
    flex-shrink: 0;
  }

  .binding-key-area {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .key-cell {
    font-family: monospace;
    font-size: 0.8em;
    padding: 3px 8px;
    background-color: var(--wb-accent-color-light);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 4px;
    color: var(--wb-text-color);
    cursor: pointer;
    white-space: nowrap;
  }

  .key-cell:hover {
    border-color: var(--wb-hover-color);
  }

  /* unbound binding — dim, dashed, reads as "click to assign" */
  .key-cell.unset {
    color: var(--wb-accent-text-color);
    background-color: transparent;
    border-style: dashed;
    font-style: italic;
  }

  .key-cell.conflict {
    border-color: var(--wb-syntax-error);
    color: var(--wb-syntax-error);
  }

  .key-cell.conflict:hover {
    border-color: #dc2626;   /* the invalid token's hover-darken (red-600 under red-500) — intentional, RULED 2026-09-19 */
  }

  .conflict-label {
    font-size: 0.7em;
    color: var(--wb-syntax-error);
    white-space: nowrap;
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* recording: same cell, tinted to read as an active input */
  .key-cell.recording {
    background-color: var(--wb-textbox-color);
    border-color: var(--wb-hover-color);
    border-style: solid;
    color: var(--wb-text-color);
    font-style: normal;
    min-width: 80px;
    text-align: center;
  }

  .conflict-warning {
    font-size: 0.75em;
    color: var(--wb-syntax-error);
  }

  /* icon affordances to the right of the hotkey cell (edit / reset / confirm / cancel).
     size only — the .icon-btn / .close-x skins are app-level (app.css) */
  .icon-btn,
  .hk-cancel {
    width: 22px;
    height: 22px;
    font-size: 0.95em;
  }

  .icon-btn.confirm:hover {
    color: var(--wb-accent);
  }

  .btn-reset-all {
    font-size: 0.75em;
    padding: 3px 10px;
    background: transparent;
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    color: var(--wb-accent-text-color);
    cursor: pointer;
  }

  .btn-reset-all:hover {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }
</style>
