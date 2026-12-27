<script lang='ts'>
  /**
   * Tags view — Obsidian-style tag pane over inline `#tag`s.
   *
   * Accordion: each row is a tag (count = total occurrences) that expands to
   * the files carrying it; clicking a file opens it at the tag's first
   * occurrence there (search-highlight included). Pure read view over
   * tag-index (beside this view) — a #tag stays a string label, not a reference.
   */
  import { get } from 'svelte/store';
  import type { Writable } from 'svelte/store';
  import { SvelteSet } from 'svelte/reactivity';
  import { getCaudexSignals, getNavigate, getSynth, getFocusItem, getEditorSearchHighlights } from '$lib/gui/context';
  import { twine } from '@wikibonsai/synth-core';
  import type { SearchHighlightSpan } from '$lib/gui/state';
  import { usePersistedViewState, usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';
  import { buildTagIndex } from '$lib/gui/tools/tags/tag-index';
  import { buildTagRows, type TagFileRow, type TagRow } from '$lib/gui/tools/tags/tag-rows';
  import ClearableInput from '$lib/gui/components/element/ClearableInput.svelte';
  import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import DocItem from '$lib/gui/components/widget/DocItem.svelte';
  import { log } from '$lib/system/logger';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const revision = caudexCtx.revision;
  const navigate = getNavigate();
  const { focusItemId } = getFocusItem();
  const editorSearchHighlights: Writable<SearchHighlightSpan[]> = getEditorSearchHighlights();

  // persisted per-pane state (restore at mount; save at dumps + destroy)
  // activeItemId is captured at mount: view state is keyed by the pane item this instance was created for
  // svelte-ignore state_referenced_locally
  const { saved: savedState } = usePersistedViewState(
    activeItemId,
    () => ({
      filterQuery,
      expanded: Array.from(expanded),
    }),
  );
  let filterQuery: string = $state(savedState.filterQuery || '');
  let filterLower = $derived(filterQuery.toLowerCase());
  let expanded: Set<string> = $state(new Set(savedState.expanded || []));
  let tagsContentEl: HTMLDivElement | undefined = $state();

  usePaneScrollPersist(() => tagsContentEl);

  // full rebuild per caudex revision — pure fn over in-memory fileContents();
  // only computed while the view is open (derived is lazy)
  let index = $derived.by(() => {
    const _rev = $revision;
    return buildTagIndex(synth.caudex.fileContents());
  });

  let rows: TagRow[] = $derived(buildTagRows(index, filterLower));

  function toggle(tag: string): void {
    if (expanded.has(tag)) {
      expanded.delete(tag);
    } else {
      expanded.add(tag);
    }
    expanded = new SvelteSet(expanded); // trigger reactivity
  }

  function expandAll(): void {
    expanded = new SvelteSet(rows.map((r: TagRow): string => r.tag));
  }

  function collapseAll(): void {
    expanded = new SvelteSet();
  }

  // open the file at the tag's first occurrence — same scroll/highlight
  // choreography as Search results (click semantics live in SmartLink)
  function openFile(file: TagFileRow, newTab: boolean): void {
    const filename: string = twine.basename(file.path);
    // await the open so focusItemId settles on the file's pane, THEN target the jump at it
    // (only that pane's surface scrolls); the editor takes it through navigate.takeJump.
    navigate.openFilePath(file.path, filename, { newTab }).then(() => {
      requestAnimationFrame(() => {
        navigate.requestJump(get(focusItemId), file.first.line + 1);
        const highlights: SearchHighlightSpan[] = [{
          line: file.first.line,
          col: file.first.col,
          length: file.first.length,
        }];
        editorSearchHighlights.set(highlights);
      });
    }).catch((e: unknown) => log.scope('tags').error('open/jump failed:', e));
  }
</script>

<div class="tags-view">
  <div class="tags-toolbar">
    <ClearableInput bind:value={filterQuery} placeholder="Filter..." />
    <BulkToggles onexpand={expandAll} oncollapse={collapseAll} noun="all tags" />
  </div>
  <div class="tags-content" bind:this={tagsContentEl}>
    {#if rows.length === 0}
      <p class="placeholder">{filterQuery ? 'No matching tags' : 'No #tags found'}</p>
    {:else}
      {#each rows as row (row.tag)}
        <div class="tag-block">
          <!-- header is a div (like ContextPane's) so the shared Caret button can nest;
               the Caret's click bubbles to the header, which toggles -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="tag-header" onclick={() => toggle(row.tag)}>
            <Caret open={expanded.has(row.tag)} label={expanded.has(row.tag) ? 'Collapse' : 'Expand'} />
            <span class="tag-name">#{row.tag}</span>
            <span class="tag-count">{row.total}</span>
          </div>
          {#if expanded.has(row.tag)}
            <!-- the shared context-item row: doctype hover tint + graph-node dot +
                 hover preview; open lands on the tag's first occurrence -->
            <div class="tag-files">
              {#each row.files as file (file.path)}
                <DocItem
                  filename={file.base}
                  detail={file.count > 1 ? String(file.count) : undefined}
                  onopen={(newTab) => openFile(file, newTab)}
                />
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .tags-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    -webkit-user-select: none;
    user-select: none;
  }

  .tags-toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    flex-shrink: 0;
  }

  .tags-content {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
  }

  .placeholder {
    padding: 12px 16px;
    font-size: 0.82em;
    font-style: italic;
    color: var(--wb-accent-text-color);
  }

  .tag-block {
    display: flex;
    flex-direction: column;
  }

  /* edge-to-edge: the hover wash fills the whole row (no inset) */
  .tag-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    cursor: pointer;
  }

  .tag-header:hover {
    background-color: var(--wb-accent-color-light);
  }

  /* the editor's cm-hashtag chip bg, but plain text color (no syntax tint) */
  .tag-name {
    color: var(--wb-text-color);
    background-color: var(--wb-syntax-tag-bg);
    border-radius: 3px;
    padding: 1px 5px;
    font-size: 0.85em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tag-count {
    margin-left: auto;
    font-size: 0.75em;
    color: var(--wb-accent-text-color);
  }

  /* indent the file rows under their tag header */
  .tag-files {
    padding-left: 20px;
  }
</style>
