<script lang='ts'>
  import { fade } from 'svelte/transition';
  import type { Writable } from 'svelte/store';
  import type { Busy, EditorStatus } from '$lib/gui/state';
  import { getDocuments, getSettings, getVaultConfig, getFocusItem, getSyncError, getFileOpBusy, getEditorStatus } from '$lib/gui/context';
  import { zoomLevel } from '$lib/gui/interact/zoom';
  import Loader from '$lib/gui/components/element/Loader.svelte';
  import { textCounts } from './status-bar';
  import type { TextCounts } from './status-bar';

  const documents = getDocuments();
  const settings = getSettings();
  const { error: configError, errorDismissed } = getVaultConfig();
  const { focusItemId } = getFocusItem();
  const syncError: Writable<string | null> = getSyncError();
  const fileOpBusy: Busy = getFileOpBusy();
  const editorStatus: Writable<EditorStatus> = getEditorStatus();
  const busyLabel = fileOpBusy.label;

  // browser-style transient zoom readout: flash the % in the status bar on change, then fade.
  let zoomVisible = $state(false);
  let zoomPct = $state(100);
  let zoomFirstRun = true;
  let zoomTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const level: number = $zoomLevel;
    zoomPct = Math.round(level * 100);
    if (zoomFirstRun) { zoomFirstRun = false; return; }   // don't flash on initial mount
    zoomVisible = true;
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => { zoomVisible = false; }, 1400);
  });

  let isDirty = $derived($focusItemId ? ($documents[$focusItemId]?.isDirty || false) : false);
  let isDeleted = $derived($focusItemId ? ($documents[$focusItemId]?.isDeleted || false) : false);

  // file path segments for the active document
  let pathSegments = $derived.by((): string[] => {
    const id = $focusItemId;
    const doc = id ? $documents[id] : null;
    const fp = doc?.path || $editorStatus.filepath || '';
    if (!fp) return [];
    const vaultPath = $settings.path;
    let rel = fp;
    if (vaultPath && fp.startsWith(vaultPath)) {
      rel = fp.slice(vaultPath.length);
    }
    return rel.split('/').filter(Boolean);
  });

  // the focused document's text stats; none without a focused document
  let counts: TextCounts | null = $derived.by((): TextCounts | null => {
    const id: string = $focusItemId;
    const doc: MkdnDoc | undefined = id ? $documents[id] : undefined;
    return doc ? textCounts(doc.mkdn) : null;
  });
  // the cursor shows while the focused tab's editor is the one reporting it
  let cursorShown: boolean = $derived(counts !== null && $editorStatus.itemId === $focusItemId);
</script>

<div class="status-bar">
  <div class="status-bar-left">
    <button
      class="save-indicator"
      class:unsaved={isDirty}
      class:deleted={isDeleted}
      disabled={!isDirty || isDeleted}
      onclick={() => void documents.save($focusItemId)}
      title={isDeleted ? 'File deleted from disk' : isDirty ? 'Unsaved changes — click to save (⌘S)' : 'All changes saved'}>
      {isDeleted ? 'deleted' : isDirty ? 'unsaved' : 'saved'}
    </button>
    {#if pathSegments.length > 0}
      <span class="filepath" title={$editorStatus.filepath}>
        {#each pathSegments as seg, i (i)}
          {#if i > 0}<span class="path-sep">/</span>{/if}
          {#if i === pathSegments.length - 1}
            <span class="path-filename">{seg}</span>
          {:else}
            <span class="path-dir">{seg}</span>
          {/if}
        {/each}
      </span>
    {/if}
  </div>
  <div class="status-bar-right">
    {#if $busyLabel}
      <span class="stat busy-stat"><Loader size="mini" /> {$busyLabel}</span>
    {/if}
    {#if $configError && $errorDismissed}
      <button class="stat sync-error config-chip" title={$configError} onclick={() => errorDismissed.set(false)}>config error</button>
    {/if}
    {#if $syncError}
      <span class="stat sync-error" title={$syncError}>sync failed</span>
    {/if}
    {#if zoomVisible}
      <span class="stat zoom-stat" transition:fade={{ duration: 150 }} title="View zoom">{zoomPct}%</span>
    {/if}
    {#if cursorShown}
      <span class="stat cursor-stat">Ln {$editorStatus.cursorLine}, Col {$editorStatus.cursorCol}</span>
    {/if}
    {#if counts}
      <span class="stat count-stat">{counts.lines} lines</span>
      <span class="stat count-stat">{counts.words} words</span>
      <span class="stat count-stat">{counts.chars} chars</span>
    {/if}
    <span class="stat encoding-stat">UTF-8</span>
  </div>
</div>

<style>
  .status-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    height: var(--chrome-statusbar-height);
    padding: 0 10px;
    background-color: var(--chrome-frame);
    border-top: 1px solid var(--chrome-divider);
    font-size: var(--chrome-statusbar-font);
    color: var(--wb-accent-text-color);
    flex-shrink: 0;
  }

  .status-bar-left {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
  }

  .status-bar-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
  }


  .save-indicator {
    /* tuck flush into the bottom-left corner: cancel the bar's left padding and
     * fill its full height, no rounded pill. margin-top:-1px covers the bar's 1px
     * top border so the badge reaches the very top edge (U3: kill the light sliver). */
    align-self: stretch;
    display: flex;
    align-items: center;
    margin-left: -10px;
    margin-top: -1px;
    padding: 0 8px;
    border: none;
    border-radius: 0;
    font-family: inherit;
    font-size: 0.9em;
    letter-spacing: 0.02em;
    background-color: color-mix(in srgb, var(--wb-accent) 20%, transparent);
    color: var(--wb-syntax-wiki);
  }

  /* islands: a rounded badge centered in the frame's corner, inset as far from
   * the left edge as from the top and bottom ((34 - 22) / 2 = 6) */
  :global(html[data-look='islands']) .save-indicator {
    align-self: center;
    height: 22px;
    margin-left: -4px;
    margin-top: 0;
    border-radius: 4px;
  }

  .save-indicator:disabled {
    cursor: default;
  }

  .save-indicator.unsaved {
    background-color: color-mix(in srgb, var(--wb-accent-warn) 20%, transparent);
    color: var(--wb-accent-warn);
    cursor: pointer;
  }

  .save-indicator.unsaved:hover {
    background-color: color-mix(in srgb, var(--wb-accent-warn) 35%, transparent);
  }

  .save-indicator.deleted {
    background-color: color-mix(in srgb, var(--wb-syntax-error) 20%, transparent);
    color: var(--wb-syntax-error);
  }

  .filepath {
    display: flex;
    align-items: center;
    overflow: hidden;
    white-space: nowrap;
    min-width: 0;
  }

  .path-dir {
    opacity: 0.7;
  }

  .path-sep {
    margin: 0 3px;
    opacity: 0.4;
  }

  .path-filename {
    color: var(--wb-text-color);
  }

  .stat {
    white-space: nowrap;
  }


  /* a slow file op: the mini sprout loader beside its label */
  .busy-stat {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  /* focus-sync failure: the index may be stale vs disk; hover for the error */
  .sync-error {
    padding: 0 6px;
    border-radius: 4px;
    background-color: color-mix(in srgb, var(--wb-syntax-error) 20%, transparent);
    color: var(--wb-syntax-error);
  }

  .config-chip {
    border: none;
    font-family: inherit;
    font-size: inherit;
    cursor: pointer;
  }

  /* the text encoding: outlined in the separator line color, with the status chips' corners */
  .encoding-stat {
    padding: 0 6px;
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
  }

  /* zoom readout: brighter than the dimmed stats + an accent pill so the flash reads clearly */
  .zoom-stat {
    padding: 0 6px;
    border-radius: 4px;
    background-color: var(--wb-accent-hover-bg, var(--wb-accent-color-light));
    color: var(--wb-text-color);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
</style>
