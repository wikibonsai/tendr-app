<script lang='ts'>
  import { getDocuments, getFocusItem, getNavigate } from '$lib/gui/context';
  import { usePersistedViewState, usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';

  const documents = getDocuments();
  const navigate = getNavigate();
  // deferred: heading re-parse runs off the nav critical path. See reactive/deferred.ts.
  const { deferredFocusItemId } = getFocusItem();
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import { parseHeadings } from './parse-headings';
  import type { HeadingNode } from './nest';
  import { parseKeys } from './parse-keys';
  import { twine } from '@wikibonsai/synth-core';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  // persisted per-pane state (restore at mount; save at dumps + destroy)
  // activeItemId is captured at mount: view state is keyed by the pane item this instance was created for
  // svelte-ignore state_referenced_locally
  const { saved: savedState } = usePersistedViewState(
    activeItemId,
    () => ({
      collapsedHeadings,
    }),
  );

  // collapsed headings per document shown in this view: document → HeadingNode keys
  let collapsedHeadings: Record<string, string[]> = $state.raw(savedState.collapsedHeadings ?? {});
  let outlineContentEl: HTMLDivElement | undefined = $state();

  usePaneScrollPersist(() => outlineContentEl);

  // Get the focused editor document's content + name (name picks the outline parser)
  // + identity (keys its collapsed headings, as the editor keys its per-file state)
  let activeDoc = $derived.by(() => {
    const itemId: string = $deferredFocusItemId;
    if (!itemId) return { mkdn: '', filename: '', key: '' };
    const doc: MkdnDoc | undefined = $documents[itemId];
    return { mkdn: doc?.mkdn ?? '', filename: doc?.filename ?? '', key: doc?.path || doc?.filename || '' };
  });

  // markdown → heading outline; toml/yaml → key/table outline (same HeadingNode shape, so
  // rendering + jump-to-line are identical).
  let headings = $derived.by(() => {
    const lang = twine.keyLangFor(activeDoc.filename);
    return lang ? parseKeys(activeDoc.mkdn, lang) : parseHeadings(activeDoc.mkdn);
  });

  // a document with nothing collapsed has no entry
  let collapsed: ReadonlySet<string> = $derived(new Set(collapsedHeadings[activeDoc.key] ?? []));

  function toggleCollapse(heading: string): void {
    const keys: string[] = collapsed.has(heading)
                         ? Array.from(collapsed).filter((k: string): boolean => k !== heading)
                         : [...collapsed, heading];
    const { [activeDoc.key]: _prev, ...others } = collapsedHeadings;
    collapsedHeadings = (keys.length > 0) ? { ...others, [activeDoc.key]: keys } : others;
  }

  function scrollToHeading(line: number): void {
    // target the FOCUSED editor's item (the doc this outline is showing — deferredFocusItemId
    // is the same id `activeDoc` resolves against above), so ONLY that pane's surface scrolls.
    // line from parseHeadings is 0-indexed, CM6 doc.line is 1-indexed.
    navigate.requestJump($deferredFocusItemId, line + 1);
  }
</script>

<div class="outline-view">
  <div class="outline-content" bind:this={outlineContentEl}>
    {#if headings.length === 0}
      <p class="placeholder">No headings</p>
    {:else}
      {@render headingList(headings)}
    {/if}
  </div>
</div>

{#snippet headingList(nodes: HeadingNode[])}
  <ul class="heading-list">
    {#each nodes as node (node.line)}
      <li>
        <div class="heading-row">
          {#if node.children.length > 0}
            <Caret
              open={!collapsed.has(node.key)}
              label={collapsed.has(node.key) ? 'Expand' : 'Collapse'}
              onclick={() => toggleCollapse(node.key)}
            />
          {:else}
            <span class="collapse-spacer"></span>
          {/if}
          <button
            class="heading-btn level-{node.level}"
            title="Line {node.line + 1}"
            onclick={() => scrollToHeading(node.line)}
          >
            {node.text}
          </button>
        </div>
        {#if node.children.length > 0 && !collapsed.has(node.key)}
          {@render headingList(node.children)}
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<style>
  .outline-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
  }

  .outline-content {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
    /* own stacking context: keeps the rows' negative-z hover wash above the pane
       surface (and the left overshoot clips at this box = the pane edge) */
    position: relative;
    z-index: 0;
  }

  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    font-style: italic;
    padding: 8px 12px;
  }

  .heading-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  /* nested lists get a left border as an indent guide */
  /* margin-left aligns the guide line with the center of the parent's Caret slot (20px wide → center at 10px) */
  .heading-list .heading-list {
    margin-left: 10px;
    padding-left: 6px;
    border-left: 1px solid var(--wb-accent-color-light);
  }

  li {
    margin: 0;
  }

  .heading-row {
    display: flex;
    align-items: center;
    position: relative;   /* anchor the full-bleed hover wash below */
  }

  /* full-bleed hover wash: a pseudo (still triggered by the button alone) runs left
     across the caret slot + indent guides to the pane edge; z-index -1 keeps the
     text and the guide borders painting above it */
  .heading-row:has(.heading-btn:hover)::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
    left: -9999px;        /* overshoot clips at the pane edge (.outline-content) */
    background-color: var(--wb-hover-bg);
    pointer-events: none;
    z-index: -1;
  }

  /* the leaf placeholder matches the shared Caret's 20px slot for alignment */
  .collapse-spacer {
    width: 20px;
    flex-shrink: 0;
  }

  .heading-btn {
    display: block;
    flex: 1;
    text-align: left;
    background: none;
    border: none;
    padding: 3px 4px;
    /* edge-to-edge: the hover wash runs square to the row's right edge */
    font-size: 0.85em;
    color: var(--wb-text-color);
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  /* NB: the hover wash lives on .heading-row's ::before (full-bleed) above */
</style>
