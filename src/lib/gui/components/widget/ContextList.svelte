<script lang='ts'>
  /**
   * A ContextPhase item row + its back-reference accordion.
   *
   * The phase-view inverse of ContextItem's rows: expanding shows WHICH
   * files reference this item — one ContextItem per source file, each with
   * its own snippet accordion (stored positions for links/embeds; attr-only
   * sources derive positions from the text). Rows are built LAZILY on expand —
   * a zombie's fan-in can be arbitrarily large, so only the count badge (an
   * index-backed tally) is paid for up front.
   *
   * Isolates naturally show no chevron (nothing references them).
   */
  import { getCaudexSignals, getNavigate, getSynth } from '$lib/gui/context';
  import { newTabForClick } from '$lib/gui/interact/wikilinks';
  import { usePaneRowToggle } from '$lib/gui/tools/tool-view-state.svelte';
  import { useBulkPulseRow } from '$lib/gui/reactive/bulk-pulse.svelte';
  import { backRefCount, allBackRefRows, type RefRow } from '$lib/gui/tools/context/ref-rows';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import DocItem from './DocItem.svelte';
  import ContextItem from './ContextItem.svelte';
  import VirtualList from '$lib/gui/components/element/VirtualList.svelte';
  import { log } from '$lib/system/logger';

  interface Props {
    filename: string;
    // expand/collapse-all pulse from the view toolbar (same contract as
    // ContextItem): a bumping seq + the desired mode
    bulkSeq?: number;
    bulkMode?: 'expand' | 'collapse';
    // show the back-reference fan-in accordion (chevron + count + referencing
    // files). Off → a flat cell (orphans: the fan-in reads as noise there —
    // RULED 2026-09-04).
    backrefs?: boolean;
  }

  let { filename, bulkSeq = 0, bulkMode = 'collapse', backrefs = true }: Props = $props();

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const navigate = getNavigate();

  // open a backref occurrence's source file at the ref's line (snippet refLineNum);
  // cmd/ctrl-click opens a new tab.
  function openOccurrence(contentFilename: string, line: number | undefined, event: MouseEvent): void {
    void navigate.openByFilename(contentFilename, { newTab: newTabForClick(event), line })
      .catch((e: unknown) => log.scope('context').error('open occurrence failed:', e));
  }

  const treeRevision = caudexCtx.treeRevision;
  const webRevision = caudexCtx.webRevision;

  // self-persist this row's expand under the pane (a file lands in at
  // most one section, so `list:<filename>` is unique across
  // orphan/isolate/zombie). Rows are
  // virtualized + rebuilt on relation changes, so local state alone dies.
  // filename is the row's mount-time identity; rows rebuild on relation changes
  // svelte-ignore state_referenced_locally
  const rowToggle = usePaneRowToggle(`list:${filename}`);
  let expanded: boolean = $state(rowToggle?.initial ?? false);

  let nodeId: string | null = $derived.by(() => {
    const _rev = $treeRevision + $webRevision;
    const cdx = synth.caudex.inst();
    if (!cdx) return null;
    const node = cdx.find('filename', filename);
    return node?.id ?? null;
  });

  // cheap, index-backed — safe to compute per visible row (VirtualList windows)
  let refCount: number = $derived.by(() => {
    const _rev = $treeRevision + $webRevision;
    const cdx = synth.caudex.inst();
    if (!cdx || !nodeId) return 0;
    return backRefCount(cdx, nodeId);
  });

  // expandable only when back-refs are shown AND there's something to reveal
  // (isolates have no fan-in; orphans opt out via backrefs={false})
  let expandable: boolean = $derived(backrefs && refCount > 0);

  // toolbar bulk pulse + manual toggle, via the shared latch (reactive/bulk-pulse —
  // see useBulkPulseRow for the seed-0 + expand-waits-for-expandable fixes).
  const pulse = useBulkPulseRow({
    bulkSeq: (): number => bulkSeq,
    bulkMode: (): 'expand' | 'collapse' => bulkMode,
    expandable: (): boolean => expandable,
    expanded: (): boolean => expanded,
    setExpanded: (v: boolean): void => { expanded = v; },
    rowToggle,
  });
  const toggle = (): void => pulse.toggle();

  // the expensive walk happens only while expanded
  let sourceRows: RefRow[] = $derived.by(() => {
    if (!expanded) return [];
    const _rev = $treeRevision + $webRevision;
    const cdx = synth.caudex.inst();
    if (!cdx || !nodeId) return [];
    return allBackRefRows(cdx, nodeId)
      .sort((a, b) => a.filename.localeCompare(b.filename));
  });
</script>

<div class="list-item">
  <div class="acc-row">
    {#if expandable}
      <Caret open={expanded} label={expanded ? 'hide referencing files' : 'show referencing files'} onclick={toggle} />
    {:else}
      <span class="acc-toggle-spacer"></span>
    {/if}
    <div class="acc-cell">
      <DocItem {filename} />
    </div>
    {#if expandable}
      <span class="acc-count" title="{refCount} back-reference{refCount === 1 ? '' : 's'}">{refCount}</span>
    {/if}
  </div>
  <!-- gate on `expandable` too, not just `expanded`: a persisted expand from an
       earlier session (expandedRows) would otherwise resurrect the fan-in on a
       row that's since become non-expandable (backrefs={false} / refCount 0) -->
  {#if expandable && expanded}
    <div class="list-sources">
      <VirtualList items={sourceRows}>
        {#snippet row(src)}
          <ContextItem
            filename={src.filename}
            detail={src.detail}
            types={src.types}
            titleOnly
            contentFilename={src.contentFilename}
            refs={src.refs}
            deriveTarget={filename}
            onopenoccurrence={(e, _occ, line) => openOccurrence(src.contentFilename, line, e)}
          />
        {/snippet}
      </VirtualList>
    </div>
  {/if}
</div>

<style>
  .list-item {
    break-inside: avoid;
  }

  /* row shell = the app-level .acc-* accordion classes (app.css) */

  .list-sources {
    margin: 1px 0 3px 12px;
    padding-left: 4px;
    border-left: 1px solid var(--wb-accent-color-dark);
  }
</style>
