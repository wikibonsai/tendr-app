<script lang='ts'>
  import { untrack } from 'svelte';
  import { get } from 'svelte/store';
  import type { Writable } from 'svelte/store';
  import type { SearchHighlightSpan } from '$lib/gui/state';
  import { getCaudexSignals, getSettings, getNavigate, getSynth, getFocusItem, getEditorSearchHighlights, getSearchFocusReq } from '$lib/gui/context';
  import { activateLink } from '$lib/gui/interact/wikilinks';
  import { usePersistedViewState, usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';
  import { setViewState } from '$lib/gui/tools/tool-state';

  const caudex = getCaudexSignals();
  const synth = getSynth();
  const settings = getSettings();
  const navigate = getNavigate();
  const { focusItemId } = getFocusItem();
  const editorSearchHighlights: Writable<SearchHighlightSpan[]> = getEditorSearchHighlights();
  const searchFocusReq: Writable<number> = getSearchFocusReq();

  import ContextItem, { type RefOccurrence } from '$lib/gui/components/widget/ContextItem.svelte';
  import { twine } from '@wikibonsai/synth-core';
  import { forage } from '@wikibonsai/synth-core';
  import type { kernel } from '@wikibonsai/synth-core';
  import { buildRow, type SearchFile, type SearchRow } from './search-rows';
  import SearchToggles from '$lib/gui/components/element/SearchToggles.svelte';
  import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';
  import { createBulkPulse } from '$lib/gui/reactive/bulk-pulse.svelte';
  import { createDebounced } from '$lib/gui/reactive/debounced';
  import ClearableInput from '$lib/gui/components/element/ClearableInput.svelte';
  import { log } from '$lib/system/logger';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  // persisted per-pane state (restore at mount; save at dumps + destroy)
  // activeItemId is captured at mount: view state is keyed by the pane item this instance was created for
  // svelte-ignore state_referenced_locally
  const { saved: savedState, itemId: viewItemId } = usePersistedViewState(
    activeItemId,
    () => ({
      query,
      caseSensitive,
      filterFilename,
      filterMetadata,
      filterContent,
    }),
  );

  let query: string = $state(savedState.query || '');
  let results: SearchFile[] = $state([]);
  // the result's error half: invalid /regex/, refused patterns (never a silent no-match)
  let errors: string[] = $state([]);
  // found-item counts for the results summary (files matched + total matches across them)
  let totalMatches: number = $derived(results.reduce((sum, r) => sum + r.matches.length, 0));
  const searchDebounce = createDebounced(150);
  // expand/collapse-all pulse (each ContextItem row applies it; fresh
  // results fire an expand so matches arrive open, like before) — shared composable
  const bulk = createBulkPulse('expand');

  // the searchAll hotkey bumps searchFocusReq; focus the input when it moves.
  // On a fresh mount triggered BY the hotkey, this effect's first run sees the
  // already-bumped counter (> the 0 baseline) and focuses; at app startup the
  // counter hasn't moved, so a restored Search pane never steals focus.
  let searchInput: ClearableInput | undefined = $state();
  let lastFocusReq: number = 0;
  $effect(() => {
    const req: number = $searchFocusReq;
    if (req > lastFocusReq) {
      lastFocusReq = req;
      searchInput?.focus();
    }
  });


  // one row per result file: matches (line + col spans) become positioned
  // occurrences in the file's TEXT, so ContextItem's accordion machinery
  // (snippet windows, line numbers, mark extents) applies unchanged.
  // (the pure position math lives in search-rows.ts)
  let rows: SearchRow[] = $derived(
    results.map((r: SearchFile) => buildRow(r, synth.caudex.fileContents()[r.uri] ?? '')));

  // scroll persistence — results render ASYNC (the restored query re-runs
  // through the debounce), so gate the scroller on rows: the helper's effect
  // re-fires when content arrives and the restore applies against real height
  // instead of clamping to 0 on the still-empty pane.
  let resultsEl: HTMLElement | undefined = $state();
  usePaneScrollPersist(() => (rows.length ? resultsEl : undefined));

  // persisted rows/scroll are QUERY-scoped (RULED 2026-09-04): they restore
  // only under the query they were saved with — which persists alongside them,
  // so an unchanged pane comes back intact. New input text (typing or the
  // clear ×) resets both; the fresh search's expand pulse repopulates
  // expandedRows for the new query. Filter/case toggles do NOT reset — only
  // query text does.
  function onQueryInput(): void {
    setViewState(viewItemId, { expandedRows: [], scrollTop: 0 });
    if (resultsEl) { resultsEl.scrollTop = 0; }
    runSearch();
  }

  let caseSensitive: boolean = $state(savedState.caseSensitive ?? false);
  // query syntax (not toggles): /pattern/ = regex, "…" = exact adjacent phrase,
  // an unquoted multi-word query = AND of whole words, a space-padded term =
  // whole-word — see SearchToggles / the forage-search engine.

  let filterFilename: boolean = $state(savedState.filterFilename ?? true);
  let filterMetadata: boolean = $state(savedState.filterMetadata ?? true);
  let filterContent: boolean = $state(savedState.filterContent ?? true);

  const caudexRevision = caudex.revision;
  const caudexReady = caudex.ready;

  // The index is the ONE shared instance hosted by the caudex core: lazy-built there,
  // patched incrementally by the raw-file mutations — the view-local rebuild and its
  // dirty-marking died with it (the "revision storm" fix lives in the core now).
  // Settings ride each QUERY (per-query fuzzy/boosts), not the build, so this view's
  // knobs don't fight the wizard's over the shared instance.
  let indexReady: boolean = false;              // captured from the reactive store
  let queryEngineOpts: kernel.CmdArgs<'search'>[1] = {};    // captured from settings (plain read in runSearch)
  let searchRun: number = 0;                    // the newest run; an older answer is dropped

  $effect(() => {
    const _rev = $caudexRevision;               // subscribe: content changed
    indexReady = $caudexReady;
    const s: SearchSettings | undefined = $settings.search;   // subscribe: settings changed
    queryEngineOpts = s ? {
      maxResults: s.maxResults,
      fuzzy: s.fuzzy,
      boosts: {
        filename: s.filenameBoost,
        body: s.bodyBoost,
        metadata: s.metadataBoost,
      },
    } : {};
    // Marking the index dirty is not enough: the DISPLAYED `results` are a query-driven
    // snapshot that nothing else recomputes, so on a content/settings change they go stale
    // (edited/deleted matches linger, files that no longer match stay listed). If a search
    // is active, re-run it so results reflect current content — debounced, and the index
    // still builds lazily core-side on first query, so an empty query pays nothing. untrack() so
    // this depends on revision/settings ONLY, not on `query` (typing already runs the
    // search via the input handler; subscribing here would double-fire + dirty on keystroke).
    // background refresh (content/settings changed): re-run to keep results
    // fresh, but do NOT re-pulse expand/collapse — that would stomp the user's
    // current expand state a second or two after they set it.
    untrack(() => {
      if (query.trim()) runSearch(false);
    });
  });



  // autoExpand: a USER search (typing / toggling filters) opens the matches, the
  // pre-accordion behavior. A background refresh passes false so it doesn't
  // re-pulse the user's expand/collapse state.
  function runSearch(autoExpand: boolean = true) {
    searchDebounce.schedule(() => {
      if (!query.trim()) {
        searchRun++;
        results = [];
        errors = [];
        return;
      }
      if (indexReady) {
        const fields: forage.SearchFields = {
          filename: filterFilename,
          body: filterContent,
          metadata: filterMetadata,
        };
        const run: number = ++searchRun;
        void synth.cmd.search(query, { ...queryEngineOpts, caseSensitive, fields })
          .then((answer: kernel.CmdReturns<'search'>) => {
            if (run !== searchRun) return;
            results = answer.files;
            errors = answer.errors;
            if (autoExpand) bulk.expandAll();
          })
          .catch((e: unknown) => {
            if (run !== searchRun) return;
            results = [];
            errors = [twine.errMsg(e)];
          });
      }
    });
  }

  function openOccurrence(event: MouseEvent, occ: RefOccurrence, row: SearchRow): void {
    const match: forage.SearchMatch | undefined = typeof occ.position === 'number' ? row.matchAt.get(occ.position) : undefined;
    openResult(event, row.result, match);
  }

  function openResult(event: MouseEvent, result: SearchFile, match?: forage.SearchMatch) {
    // single click → current/refocus; double-click or Cmd/Ctrl-click → new tab.
    // the match scroll/highlight runs inside the callback so it fires when the open
    // actually happens (a plain click is deferred for double-click detection).
    activateLink(event, result.uri, (newTab) => {
      // await the open so focusItemId settles on the file's pane, THEN target the jump at it
      // (only that pane's surface scrolls); the editor takes it through navigate.takeJump.
      navigate.openFilePath(result.uri, result.name, { newTab }).then(() => {
        if (!match) return;
        requestAnimationFrame(() => {
          navigate.requestJump(get(focusItemId), match.line + 1);
          const highlights: SearchHighlightSpan[] = match.spans.map(s => ({
            line: match.line,
            col: s.col,
            length: s.length,
          }));
          editorSearchHighlights.set(highlights);
        });
      }).catch((e: unknown) => log.scope('search').error('open/jump failed:', e));
    });
  }

</script>

<div class="search-view">
  <div class="search-header">
    <div class="search-input-row">
      <ClearableInput
        bind:this={searchInput}
        bind:value={query}
        placeholder='Search…  /regex/  "whole phrase"'
        oninput={onQueryInput}
        --input-padding="4px 8px"
        --input-radius="4px"
        --input-font-size="13px"
        --input-height="30px"
      >
        {#snippet controls()}
          <!-- case toggle rides inside the bar, left of the clear × -->
          <SearchToggles
            bind:caseSensitive
            onchange={() => runSearch()}
          />
        {/snippet}
      </ClearableInput>
      <!-- expand / collapse-all sit OUTSIDE, to the right of the search bar -->
      <BulkToggles onexpand={bulk.expandAll} oncollapse={bulk.collapseAll} noun="all matches" />
    </div>
    <div class="search-filters">
      <button class="filter-btn" class:active={filterFilename} onclick={() => { filterFilename = !filterFilename; runSearch(); }} title="Search filenames">filenames</button>
      <button class="filter-btn" class:active={filterMetadata} onclick={() => { filterMetadata = !filterMetadata; runSearch(); }} title="Search metadata (CAML attributes + YAML frontmatter)">metadata</button>
      <button class="filter-btn" class:active={filterContent} onclick={() => { filterContent = !filterContent; runSearch(); }} title="Search file content">content</button>
    </div>
    {#if errors.length > 0}
      <!-- the result's error hint (design--forage-search §4): degraded ≠ no matches -->
      <div class="search-error" role="status">{errors[0]}</div>
    {/if}
  </div>
  <div class="search-results" bind:this={resultsEl}>
    {#if !query.trim()}
      <p class="placeholder">Type to search across all files</p>
    {:else if results.length === 0}
      <p class="placeholder">No results found</p>
    {:else}
      <div class="results-summary">
        {results.length} {results.length === 1 ? 'file' : 'files'} · {totalMatches} {totalMatches === 1 ? 'match' : 'matches'}
      </div>
      {#each rows as row (row.result.uri)}
        <!-- the shared context-item accordion: dot + filename cell, span-count
             badge, expandable line-numbered snippets (match marked; arrows
             reveal surrounding context). Snippets CLICK to the match's line. -->
        <ContextItem
          filename={twine.stripMdExt(row.result.name)}
          contentFilename={twine.stripMdExt(row.result.name)}
          refs={row.refs}
          bulkSeq={bulk.seq}
          bulkMode={bulk.mode}
          persistKey={row.result.uri}
          onopenoccurrence={(e: MouseEvent, occ: RefOccurrence) => openOccurrence(e, occ, row)}
        />
      {/each}
    {/if}
  </div>
</div>

<style>
  .search-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
  }

  .search-error {
    padding: 2px 8px;
    font-size: 11px;
    color: var(--color-warning, #c9a227);
  }

  .search-header {
    /* trimmed right padding (snugs the expand button); no bottom divider */
    padding: 8px 8px 8px 12px;
  }

  /* input bar + the outside expand/collapse buttons on one row */
  .search-input-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .search-filters {
    display: flex;
    gap: 4px;
    margin-top: 6px;
  }

  /* treehouze control-pane pill idiom: off = dim outline, on = filled w/ a green
     accent border (--wb-active-accent, matching the graph's filter chips). */
  .filter-btn {
    display: inline-flex;
    align-items: center;
    background: none;
    border: 1px solid var(--wb-accent-color-light);
    padding: 2px 8px;
    border-radius: 10px;
    cursor: pointer;
    font-size: 0.75em;
    color: var(--wb-accent-text-color);
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }

  .filter-btn:hover {
    border-color: var(--wb-accent-color-dark);
    color: var(--wb-text-color);
  }

  /* active = a filled NEUTRAL pill (chrome tokens only — no accent green;
     the tier toggles are scoping controls, not highlights) */
  .filter-btn.active {
    background: var(--wb-accent-color-light);
    border-color: var(--wb-accent-color-dark);
    color: var(--wb-text-color);
  }

  .search-results {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
  }

  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    font-style: italic;
    padding: 0 12px;
  }

  .results-summary {
    color: var(--wb-accent-text-color);
    font-size: 0.75em;
    padding: 2px 12px 6px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    margin-bottom: 4px;
  }
</style>
