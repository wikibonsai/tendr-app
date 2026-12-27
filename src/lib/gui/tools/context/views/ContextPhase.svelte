<script lang='ts'>
  import { getCaudexSignals, getSynth } from '$lib/gui/context';
  import { usePersistedViewState, usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';

  const caudex = getCaudexSignals();
  const synth = getSynth();
  import ContextPane from '../ContextPane.svelte';
  import ContextLoad from '../ContextLoad.svelte';
  import ContextView from '../ContextView.svelte';
  import { loadPhase, type PhaseData } from '../context-data';
  import { asyncLoad, type Loaded } from '$lib/gui/reactive/async-load.svelte';
  import { createBulkPulse } from '$lib/gui/reactive/bulk-pulse.svelte';
  import { usePaneReorder } from '../use-pane-reorder.svelte';
  import ContextList from '$lib/gui/components/widget/ContextList.svelte';
  import { PHASE_PANES, PANE_ORDER_VERSION, resolvePaneOrder } from '../pane-order';

  // orphans/isolates/zombies depend only on tree + web relations — not prose. Key on the
  // scoped signals (their sum is a monotonic "structure changed" token) so this O(n)
  // load doesn't re-run on every keystroke (see design--reactivity.md).
  const treeRevision = caudex.treeRevision;
  const webRevision = caudex.webRevision;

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
      // SPREAD (not the bare ref): `bind:collapsed={collapsedPanes.orphans}`
      // mutates a NESTED prop in place, so the reactive mirror only re-runs +
      // saves if collect() READS those props. Returning the bare object
      // subscribes to its identity, not its keys → collapse toggles never saved.
      collapsedPanes: { ...collapsedPanes },
      paneOrder,
      paneOrderV: PANE_ORDER_VERSION,
      filterQuery,
    }),
  );

  let filterQuery: string = $state(savedState.filterQuery || '');
  let filterLower = $derived(filterQuery.toLowerCase());

  // expand/collapse-all pulse (each ContextList applies it) — shared composable
  const bulk = createBulkPulse('collapse');

  let collapsedPanes: Record<string, boolean> = $state({
    spurs: false,
    orphans: false,
    isolates: false,
    zombies: false,
    ...savedState.collapsedPanes,
  });

  // drag-to-reorder the accordion sections — shared with ContextRefs via
  // use-pane-reorder. Default order + version-gated restore live in ./pane-order.
  let paneOrder: string[] = $state(resolvePaneOrder(PHASE_PANES, savedState));
  const reorder = usePaneReorder(
    () => 'context-phase:' + activeItemId,
    () => paneOrder,
    (o: string[]): void => { paneOrder = o; },
  );

  let phaseContentEl: HTMLDivElement | undefined = $state();

  usePaneScrollPersist(() => phaseContentEl);

  // the phase 2×2 (caudex NODE.PHASE):        in web      not in web
  //                              in tree     integrated     spur
  //                              not in tree   orphan      isolate
  // integrated = healthy (not listed); the other three quadrants are the panes,
  // plus zombies (a STATE, not a phase: a referenced name with no file).
  // spur = in the tree but with no web refs (structural family, no associations);
  // orphan = in the web but NOT the tree (disjoint from isolates by definition).
  // ONE load feeds all four panes, off the render path (context-data loadPhase: one
  // phases() walk plus the zombies query), so a tool switch paints before the walk runs.
  const phase: Loaded<PhaseData> = asyncLoad(
    (): string => `${$treeRevision}\u0000${$webRevision}`,
    (): PhaseData => loadPhase(synth),
  );
  let spurs = $derived(phase.value?.spurs ?? []);
  let orphans = $derived(phase.value?.orphans ?? []);
  let isolates = $derived(phase.value?.isolates ?? []);
  let zombies = $derived(phase.value?.zombies ?? []);

  function filterNames(names: string[]): string[] {
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    if (!filterLower) return sorted;
    return sorted.filter(n => n.toLowerCase().includes(filterLower));
  }

  let filteredSpurs = $derived(filterNames(spurs));
  let filteredOrphans = $derived(filterNames(orphans));
  let filteredIsolates = $derived(filterNames(isolates));
  let filteredZombies = $derived(filterNames(zombies));

  // a pane stays while its data loads, so a saved filter never blanks the view
  function paneHasContent(id: string): boolean {
    if (!filterLower || phase.value === null) return true;
    switch (id) {
      case 'spurs': return filteredSpurs.length > 0;
      case 'orphans': return filteredOrphans.length > 0;
      case 'isolates': return filteredIsolates.length > 0;
      case 'zombies': return filteredZombies.length > 0;
      default: return true;
    }
  }
</script>

<ContextView
  bind:filterQuery
  onexpand={bulk.expandAll}
  oncollapse={bulk.collapseAll}
  bind:contentEl={phaseContentEl}
  dragZone={'context-phase:' + activeItemId}
>
    {#if phase.status === 'error'}
    <!-- one load feeds every pane, so its failure shows once, in place of the panes -->
    <ContextLoad error={phase.error} />
    {:else}
    {#each paneOrder as paneId (paneId)}
    {#if paneHasContent(paneId)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="pane-drag-wrapper"
      data-pane-id={paneId}
      onpointerdown={(e) => reorder.arm(e, paneId)}
    >
    {#if paneId === 'spurs'}
    <ContextPane
      title="Spurs"
      description="✅ tree ❌ web"
      count={filteredSpurs.length}
      bind:collapsed={collapsedPanes.spurs}
      dropPosition={reorder.dropTargetPane === paneId ? reorder.dropPosition : null}
      dragHandle={true}
    >
      {#snippet icon()}
        <!-- spur: a short dead-end branch off a main line -->
        <svg width="14" height="12" viewBox="0 0 14 12">
          <path d="M1 11 Q4 6 7 5 Q10 4 13 1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          <path d="M7 5 L10.5 5.5" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity="0.6"/>
          <circle cx="10.5" cy="5.5" r="0.9" fill="currentColor" opacity="0.6"/>
        </svg>
      {/snippet}
      {#if phase.value === null}
        <ContextLoad error={null} />
      {:else if filteredSpurs.length > 0}
        {#each filteredSpurs as name (name)}
          <ContextList filename={name} bulkSeq={bulk.seq} bulkMode={bulk.mode} backrefs={false} />
        {/each}
      {:else}
        <p class="placeholder">No spurs</p>
      {/if}
    </ContextPane>
    {:else if paneId === 'orphans'}
    <ContextPane
      title="Orphans"
      description="✅ web ❌ tree"
      count={filteredOrphans.length}
      bind:collapsed={collapsedPanes.orphans}
      dropPosition={reorder.dropTargetPane === paneId ? reorder.dropPosition : null}
      dragHandle={true}
    >
      {#snippet icon()}
        <!-- broken branch — ^ shape with action lines -->
        <svg width="12" height="12" viewBox="0 0 14 12">
          <path d="M1 11 Q2 7 4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <path d="M2.5 7.5 Q2 6.5 1 6" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
          <path d="M9 4 Q11 7 13 11" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
          <path d="M11 7.5 Q11.5 6.5 12.5 6" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" opacity="0.5"/>
          <line x1="5.8" y1="2.2" x2="4.8" y2="0.5" stroke="currentColor" stroke-width="0.7" stroke-linecap="round"/>
          <line x1="8.2" y1="2.2" x2="9.2" y2="0.5" stroke="currentColor" stroke-width="0.7" stroke-linecap="round"/>
          <line x1="7" y1="4.2" x2="7" y2="6.2" stroke="currentColor" stroke-width="0.7" stroke-linecap="round"/>
        </svg>
      {/snippet}
      {#if phase.value === null}
        <ContextLoad error={null} />
      {:else if filteredOrphans.length > 0}
        {#each filteredOrphans as name (name)}
          <ContextList filename={name} bulkSeq={bulk.seq} bulkMode={bulk.mode} backrefs={false} />
        {/each}
      {:else}
        <p class="placeholder">No orphaned files</p>
      {/if}
    </ContextPane>
    {:else if paneId === 'isolates'}
    <ContextPane
      title="Isolates"
      description="❌ web ❌ tree"
      count={filteredIsolates.length}
      bind:collapsed={collapsedPanes.isolates}
      dropPosition={reorder.dropTargetPane === paneId ? reorder.dropPosition : null}
      dragHandle={true}
    >
      {#snippet icon()}
        <svg width="10" height="10" viewBox="0 0 10 10">
          <circle cx="5" cy="5" r="2" fill="currentColor"/>
        </svg>
      {/snippet}
      {#if phase.value === null}
        <ContextLoad error={null} />
      {:else if filteredIsolates.length > 0}
        {#each filteredIsolates as name (name)}
          <ContextList filename={name} bulkSeq={bulk.seq} bulkMode={bulk.mode} />
        {/each}
      {:else}
        <p class="placeholder">No isolated files</p>
      {/if}
    </ContextPane>
    {:else if paneId === 'zombies'}
    <ContextPane
      title="Zombies"
      description="❌ file — click to create"
      count={filteredZombies.length}
      bind:collapsed={collapsedPanes.zombies}
      dropPosition={reorder.dropTargetPane === paneId ? reorder.dropPosition : null}
      dragHandle={true}
    >
      {#snippet icon()}
        <!-- zombie [[]] rising from ground with gravestone -->
        <svg width="16" height="12" viewBox="0 0 16 12">
          <path d="M0 10 Q2 9.5 3 10 Q5 10.5 8 10 Q10 9.5 13 10 L16 10" fill="none" stroke="currentColor" stroke-width="0.8" opacity="0.4"/>
          <path d="M1 10 V6 Q1 4 3.2 4 Q5.4 4 5.4 6 V10" fill="none" stroke="currentColor" stroke-width="0.9"/>
          <line x1="3.2" y1="5.2" x2="3.2" y2="7.8" stroke="currentColor" stroke-width="0.7"/>
          <line x1="2.2" y1="6.3" x2="4.2" y2="6.3" stroke="currentColor" stroke-width="0.7"/>
          <g transform="translate(7.5, 2.5) rotate(10)">
            <path d="M0 0 V5.5 M0 0 H1 M0 5.5 H1" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M1.8 0 V5.5 M1.8 0 H2.8 M1.8 5.5 H2.8" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M5.4 0 V5.5 M5.4 0 H4.4 M5.4 5.5 H4.4" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M7.2 0 V5.5 M7.2 0 H6.2 M7.2 5.5 H6.2" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
          </g>
        </svg>
      {/snippet}
      {#if phase.value === null}
        <ContextLoad error={null} />
      {:else if filteredZombies.length > 0}
        {#each filteredZombies as name (name)}
          <ContextList filename={name} bulkSeq={bulk.seq} bulkMode={bulk.mode} />
        {/each}
      {:else}
        <p class="placeholder">No zombie links</p>
      {/if}
    </ContextPane>
    {/if}
    </div>
    {/if}
    {/each}
    {/if}
</ContextView>

<style>
  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.8em;
    font-style: italic;
    margin: 0;
    padding: 4px 10px;
  }
</style>
