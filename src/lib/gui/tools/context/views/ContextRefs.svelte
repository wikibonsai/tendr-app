<script lang='ts'>
  import { SvelteSet } from 'svelte/reactivity';
  import { twine } from '@wikibonsai/synth-core';
  import { forage } from '@wikibonsai/synth-core';

  import { getCaudexSignals, getDocuments, getVaultConfig, getNavigate, getSettings, getSynth, getFocusItem } from '$lib/gui/context';
  import { reftypeHoverStyle } from '$lib/gui/interact/hover-highlight';
  import { newTabForClick, resolveUnlinkedMatchOpts } from '$lib/gui/interact/wikilinks';
  import Edge from '$lib/gui/components/element/Edge.svelte';
  import SigilDivider from '$lib/gui/components/element/SigilDivider.svelte';
  import EdgeLink from '$lib/gui/components/element/EdgeLink.svelte';
  import { usePersistedViewState, usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const config = getVaultConfig();
  const documents = getDocuments();
  const navigate = getNavigate();
  const settings = getSettings();
  // deferred: this pane's per-nav loads (refs + unlinked scan) start a frame AFTER the
  // editor paints, off the nav critical path. See reactive/deferred.ts.
  const { deferredFocusItemId } = getFocusItem();

  // a context entry click opens its occurrence's file and scrolls to the line the ref
  // sits on (the snippet's refLineNum); cmd/ctrl-click opens a new tab.
  function openOccurrence(contentFilename: string, line: number | undefined, event: MouseEvent): void {
    void navigate.openByFilename(contentFilename, { newTab: newTabForClick(event), line })
      .catch((e: unknown) => log.scope('context').error('open occurrence failed:', e));
  }
  import type { RefRow } from '../ref-rows';
  import { loadRefs, loadUnlinked, type RefsData } from '../context-data';
  import { log } from '$lib/system/logger';
  import Caret from '$lib/gui/components/element/Caret.svelte';
    import ContextPane from '../ContextPane.svelte';
  import ContextLoad from '../ContextLoad.svelte';
  import ContextView from '../ContextView.svelte';
  import { usePaneReorder } from '../use-pane-reorder.svelte';
  import ContextItem from '$lib/gui/components/widget/ContextItem.svelte';
  import VirtualList from '$lib/gui/components/element/VirtualList.svelte';
  import { asyncLoad, type Loaded } from '$lib/gui/reactive/async-load.svelte';
  import { createBulkPulse } from '$lib/gui/reactive/bulk-pulse.svelte';

  const caudexRevision = caudexCtx.revision;
  // the ref panes depend only on tree (ancestors/children) + web (fore/back refs)
  // relations, plus which file is active — never on prose. Key the refs load on the scoped
  // signals so it doesn't re-run on every keystroke (see design--reactivity.md).
  const treeRevision = caudexCtx.treeRevision;
  const webRevision = caudexCtx.webRevision;

  interface Props {
    activeItemId: string;
    // which direction to show. (the TREE axis has no context view: knowtree
    // view + the editor's ancestor/children toolbars own it.)
    lens?: 'fore' | 'back';
  }

  let { activeItemId, lens = 'back' }: Props = $props();

  // panes belonging to each lens
  // focused single-direction views: linked mentions + their unlinked counterpart
  // (fore-unlinked = mentions OF others here; back-unlinked = mentions of this
  // note elsewhere — prospective refs in each direction)
  const LENS_PANES: Record<string, string[]> = {
    fore: ['forerefs', 'unlinked-fore'],
    back: ['backrefs', 'unlinked'],
  };

  // persisted per-pane state (restore at mount; save at dumps + destroy)
  // activeItemId is captured at mount: view state is keyed by the pane item this instance was created for
  // svelte-ignore state_referenced_locally
  const { saved: savedState } = usePersistedViewState(
    activeItemId,
    () => ({
      paneOrder,
      filterQuery,
      collapsedPanes: { ...collapsedPanes },
      collapsedKinds: [...collapsedKinds],
      collapsedAttrKeys: [...collapsedAttrKeys],
    }),
  );

  // search filter
  let filterQuery: string = $state(savedState.filterQuery || '');
  let filterLower = $derived(filterQuery.toLowerCase());

  // unlinked mention match options — a global Links setting ("Unlinked mentions"),
  // read live (defaults applied by resolveUnlinkedMatchOpts) rather than per-pane state.
  let ulOpts: forage.UnlinkedMatchOpts = $derived(resolveUnlinkedMatchOpts($settings.wikilinks));

  // scroll container
  let contextContentEl: HTMLDivElement | undefined = $state();

  usePaneScrollPersist(() => contextContentEl);

  // kind-section (:: / [[]] / !) collapse state — keyed `prefix:kind`.
  // restored from saved view state so leaving and returning keeps the shape.
  let collapsedKinds: Set<string> = $state(new Set(savedState.collapsedKinds ?? []));

  function toggleKind(key: string): void {
    const next: SvelteSet<string> = new SvelteSet(collapsedKinds);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    collapsedKinds = next;
  }

  // attr type collapse state (restored like the kind sections)
  let collapsedAttrKeys: Set<string> = $state(new Set(savedState.collapsedAttrKeys ?? []));

  function toggleAttrKey(key: string): void {
    const next: SvelteSet<string> = new SvelteSet(collapsedAttrKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    collapsedAttrKeys = next;
  }

  // expand-all / collapse-all — one pulse covers the attr-key groups (local
  // sets) AND every ContextItem accordion (a seq/mode pair each row applies,
  // incl. virtualized rows mounted later). Kind sections (:: [[]] !) only
  // REOPEN on expand-all — collapse-all leaves the structural dividers alone.
  const bulk = createBulkPulse('collapse');

  function expandAll(): void {
    bulk.expandAll();  // pulse the row accordions
    collapsedAttrKeys = new Set();  // + reopen this view's attr-key/kind groups
    collapsedKinds = new Set();
  }

  function collapseAll(): void {
    bulk.collapseAll();
    const keys: SvelteSet<string> = new SvelteSet<string>();
    for (const [type] of attrTypes) keys.add(lens + ':' + type);
    collapsedAttrKeys = keys;
  }

  // pane order (draggable) — restored from saved state, but only if it's a valid
  // permutation of this view's panes (guards against a stale/foreign saved order
  // leaving the lens filter empty → nothing renders)
  const DEFAULT_PANES = ['forerefs', 'unlinked-fore', 'backrefs', 'unlinked'];
  const savedOrder = savedState.paneOrder;
  let paneOrder: string[] = $state(
    Array.isArray(savedOrder)
      && savedOrder.length === DEFAULT_PANES.length
      && savedOrder.every((p: string) => DEFAULT_PANES.includes(p))
      ? savedOrder
      : DEFAULT_PANES,
  );
  // panes shown for the active lens (keeps the user's drag order within the lens)
  let visiblePanes = $derived(paneOrder.filter(p => LENS_PANES[lens].includes(p)));

  // collapse + drag-reorder — full mirror of ContextPhase (shared use-pane-reorder)
  let collapsedPanes: Record<string, boolean> = $state({
    forerefs: false, backrefs: false, unlinked: false, 'unlinked-fore': false,
    ...savedState.collapsedPanes,
  });
  let paneZone = $derived('context-refs:' + activeItemId + ':' + lens);
  const reorder = usePaneReorder(
    () => paneZone,
    () => paneOrder,
    (o: string[]): void => { paneOrder = o; },
  );

  // active filename
  let activeFilename = $derived.by(() => {
    const _rev = $caudexRevision;
    const itemId: string = $deferredFocusItemId;
    if (!itemId) return '';
    const doc: MkdnDoc | undefined = $documents[itemId];
    if (!doc?.filename) return '';
    return twine.stripMdExt(doc.filename);
  });

  // data: loaded off the render path, so a tool switch or a nav paints before it is read
  const refs: Loaded<RefsData> = asyncLoad(
    (): string => `${lens}\u0000${activeFilename}\u0000${$treeRevision}\u0000${$webRevision}`,
    (): RefsData => loadRefs(synth, activeFilename, lens),
  );

  // unlinked mentions: the back lens finds other files that name THIS file without linking it,
  // the fore lens the other files this one names without a link. Both are full-vault text
  // scans, keyed on (active file, match opts) only, NOT on every vault edit: a mention added in
  // ANOTHER file surfaces on the next navigation to this note, not live (design--reactivity.md)
  const unlinked: Loaded<string[]> = asyncLoad(
    (): string => `${lens}\u0000${activeFilename}\u0000${ulOpts.wordBoundary}|${ulOpts.hyphenAware}|${ulOpts.stemming}`,
    (): string[] => loadUnlinked(synth, activeFilename, lens, ulOpts),
  );

  // filtered data
  function filterNames(names: string[]): string[] {
    if (!filterLower) return [...names].sort((a, b) => a.localeCompare(b));
    return names.filter(n => n.toLowerCase().includes(filterLower)).sort((a, b) => a.localeCompare(b));
  }

  function filterAttrs(attrs: Record<string, string[]>): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    const keys = Object.keys(attrs).sort((a, b) => a.localeCompare(b));
    for (const type of keys) {
      const names = attrs[type];
      const filtered = filterLower
        ? names.filter(n => n.toLowerCase().includes(filterLower) || type.toLowerCase().includes(filterLower))
        : names;
      if (filtered.length > 0) result[type] = [...filtered].sort((a, b) => a.localeCompare(b));
    }
    return result;
  }

  function filterLinksArr(rows: RefRow[]): RefRow[] {
    const sorted = [...rows].sort((a, b) => a.filename.localeCompare(b.filename));
    if (!filterLower) return sorted;
    return sorted.filter(r =>
      r.filename.toLowerCase().includes(filterLower) ||
      r.refs.some(o =>
        (o.type && o.type.toLowerCase().includes(filterLower)) ||
        (o.header && o.header.toLowerCase().includes(filterLower)))
    );
  }

  // counts

  let filteredAttrs = $derived(filterAttrs(refs.value?.attrs ?? {}));
  let filteredLinks = $derived(filterLinksArr(refs.value?.links ?? []));
  let filteredEmbeds = $derived(filterLinksArr(refs.value?.embeds ?? []));
  let attrCount = $derived(Object.values(filteredAttrs).reduce((s, a) => s + a.length, 0));
  let linkCount = $derived(filteredLinks.reduce((s, r) => s + r.refs.length, 0));
  let embedCount = $derived(filteredEmbeds.reduce((s, r) => s + r.refs.length, 0));
  let refCount = $derived(attrCount + linkCount + embedCount);

  // attrs in the directional panes group BY TYPE — the fore side literally
  // mirrors the note's own caml block (`: author :: [[x]], [[y]]` -> an author
  // group holding x and y). type headers wear the reftype hover cascade.
  let attrTypes = $derived(
    Object.entries(filteredAttrs).sort((a, b) => a[0].localeCompare(b[0])));

  // attr-type headers tint to their reftype color on hover (t.attr.toml `color`,
  // same source as the graph's link cascade) — keyed on $config for live reload
  let attrTypeHover = $derived.by(() => {
    void $config;
    return (type: string): string => reftypeHoverStyle(synth.config, type);
  });


  let filteredUnlinked = $derived(filterNames(unlinked.value ?? []));

  // helper: get pane data by id
  function getPaneProps(id: string) {
    switch (id) {
      case 'forerefs': return { title: 'Linked Mentions', description: 'References in current file', count: refCount };
      case 'backrefs': return { title: 'Linked Mentions', description: 'References that point to current file', count: refCount };
      case 'unlinked': return { title: 'Unlinked Mentions', description: 'Mentions of current file without a reference', count: filteredUnlinked.length };
      case 'unlinked-fore': return { title: 'Unlinked Mentions', description: 'Mentions of other files without a reference', count: filteredUnlinked.length };
      default: return { title: id, description: '', count: 0 };
    }
  }
</script>

{#snippet refList(prefix: string, attrTypes: [string, string[]][], links: RefRow[], embeds: RefRow[])}
  <!-- three kind sections, each under its syntax sigil (name on hover):
       :: attrs · [[]] links · ! embeds — attr > link > embed precedence -->
  <SigilDivider class="kind-divider" sigil="::" closed={collapsedKinds.has(prefix + ':attrs')} title="attrs" ontoggle={() => toggleKind(prefix + ':attrs')} />
  {#if !collapsedKinds.has(prefix + ':attrs')}
  {#if attrTypes.length === 0}
    <p class="sub-empty">none</p>
  {/if}
  {#each attrTypes as [type, filenames] (type)}
    <div class="attr-group">
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="attr-key-header" style={attrTypeHover(type)} onclick={() => toggleAttrKey(prefix + ':' + type)}>
        <!-- shared Caret; no onclick — the click bubbles to the header, which toggles -->
        <Caret open={!collapsedAttrKeys.has(prefix + ':' + type)} label={collapsedAttrKeys.has(prefix + ':' + type) ? 'Expand' : 'Collapse'} />
        <!-- the edge chip leads the reftype name, mirroring the node dot's
             glyph-before-name grammar: reftype-colored, click = frame this
             group's edges in the graph (active note + every file under
             this type) -->
        <EdgeLink source={activeFilename} targets={filenames}>
          <Edge reftype={type} />
        </EdgeLink>
        <span class="attr-type">{type}</span>
        <span class="attr-count">{filenames.length}</span>
      </div>
      {#if !collapsedAttrKeys.has(prefix + ':' + type)}
        <div class="attr-children">
          {#each filenames as name, i (i)}
            <!-- attrs carry no stored position — the accordion derives occurrences
                 by scanning the text (fore: [[target]] in the active note;
                 back: [[active]] in the source) -->
            <ContextItem
              filename={name}
              contentFilename={prefix === 'back' ? name : activeFilename}
              refs={[]}
              deriveTarget={prefix === 'back' ? activeFilename : name}
              bulkSeq={bulk.seq}
              bulkMode={bulk.mode}
              onopenoccurrence={(e, _occ, line) => openOccurrence(prefix === 'back' ? name : activeFilename, line, e)}
              persistKey={prefix + ':attr:' + activeFilename + ':' + name}
            />
          {/each}
        </div>
      {/if}
    </div>
  {/each}
  {/if}
  <SigilDivider class="kind-divider" sigil="[[]]" closed={collapsedKinds.has(prefix + ':links')} title="links" ontoggle={() => toggleKind(prefix + ':links')} />
  {#if !collapsedKinds.has(prefix + ':links')}
  {#if links.length === 0}
    <p class="sub-empty">none</p>
  {:else}
    <VirtualList items={links} maxHeight="none">
      {#snippet row(link)}
        <ContextItem
          filename={link.filename}
          detail={link.detail}
          types={link.types}
          titleOnly
          contentFilename={link.contentFilename}
          refs={link.refs}
          bulkSeq={bulk.seq}
          bulkMode={bulk.mode}
          onopenoccurrence={(e, _occ, line) => openOccurrence(link.contentFilename, line, e)}
          persistKey={prefix + ':link:' + activeFilename + ':' + link.filename + (link.detail ? '#' + link.detail : '')}
        />
      {/snippet}
    </VirtualList>
  {/if}
  {/if}
  <SigilDivider class="kind-divider" sigil="!" closed={collapsedKinds.has(prefix + ':embeds')} title="embeds" ontoggle={() => toggleKind(prefix + ':embeds')} />
  {#if !collapsedKinds.has(prefix + ':embeds')}
  {#if embeds.length === 0}
    <p class="sub-empty">none</p>
  {:else}
    <VirtualList items={embeds} maxHeight="none">
      {#snippet row(embed)}
        <ContextItem
          filename={embed.filename}
          detail={embed.detail}
          types={embed.types}
          titleOnly
          contentFilename={embed.contentFilename}
          refs={embed.refs}
          bulkSeq={bulk.seq}
          bulkMode={bulk.mode}
          onopenoccurrence={(e, _occ, line) => openOccurrence(embed.contentFilename, line, e)}
          persistKey={prefix + ':embed:' + activeFilename + ':' + embed.filename + (embed.detail ? '#' + embed.detail : '')}
        />
      {/snippet}
    </VirtualList>
  {/if}
  {/if}
{/snippet}


<ContextView
  bind:filterQuery
  onexpand={expandAll}
  oncollapse={collapseAll}
  noun="all contexts"
  bind:contentEl={contextContentEl}
  dragZone={paneZone}
>
    {#if !activeFilename}
      <p class="placeholder">No file selected</p>
    {:else}
      {#each visiblePanes as paneId (paneId)}
        <!-- panes always render: a filter that matches nothing leaves the
             mention headers + ::/[[]]/! subheaders in place, shown empty -->
        {@const props = getPaneProps(paneId)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="pane-drag-wrapper" data-pane-id={paneId} onpointerdown={(e) => reorder.arm(e, paneId)}>
        <ContextPane
          title={props.title}
          description={props.description}
          count={props.count}
          bind:collapsed={collapsedPanes[paneId]}
          dropPosition={reorder.dropTargetPane === paneId ? reorder.dropPosition : null}
          dragHandle={true}
        >
          {#snippet icon()}
            {#if paneId === 'forerefs' || paneId === 'backrefs'}
              <!-- two LINKED nodes — the unlinked icon's geometry, plus the edge -->
              <svg width="10" height="10" viewBox="0 0 10 10"><circle cx="2" cy="5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><line x1="3.5" y1="5" x2="6.5" y2="5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
            {:else if paneId === 'unlinked' || paneId === 'unlinked-fore'}
              <!-- two disconnected nodes (same geometry, no edge) -->
              <svg width="10" height="10" viewBox="0 0 10 10"><circle cx="2" cy="5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
            {/if}
          {/snippet}
          {#if paneId === 'forerefs' || paneId === 'backrefs'}
            {#if refs.status === 'error' || refs.value === null}
              <ContextLoad error={refs.error} />
            {:else}
              {@render refList(lens, attrTypes, filteredLinks, filteredEmbeds)}
            {/if}

          {:else if unlinked.status === 'error' || unlinked.value === null}
            <ContextLoad error={unlinked.error} />

          {:else if paneId === 'unlinked'}
            {#if filteredUnlinked.length > 0}
              <!-- non-virtualized so rows flow into the pane's @container columns
                   (single column -> table on wide), matching the attr groups -->
              {#each filteredUnlinked as name (name)}
                <!-- mentions of the ACTIVE note in the row's file — the
                     accordion scans that file's text for the active name -->
                <ContextItem
                  filename={name}
                  contentFilename={name}
                  refs={[]}
                  deriveMention={activeFilename}
                  mentionOpts={ulOpts}
                  bulkSeq={bulk.seq}
                  bulkMode={bulk.mode}
                  onopenoccurrence={(e, _occ, line) => openOccurrence(name, line, e)}
                  persistKey={'ul-back:' + activeFilename + ':' + name}
                />
              {/each}
            {:else}
              <p class="placeholder">No unlinked mentions</p>
            {/if}

          {:else if paneId === 'unlinked-fore'}
            {#if filteredUnlinked.length > 0}
              {#each filteredUnlinked as name (name)}
                <!-- mentions of the row's name in the ACTIVE note -->
                <ContextItem
                  filename={name}
                  contentFilename={activeFilename}
                  refs={[]}
                  deriveMention={name}
                  mentionOpts={ulOpts}
                  bulkSeq={bulk.seq}
                  bulkMode={bulk.mode}
                  onopenoccurrence={(e, _occ, line) => openOccurrence(activeFilename, line, e)}
                  persistKey={'ul-fore:' + activeFilename + ':' + name}
                />
              {/each}
            {:else}
              <p class="placeholder">No unlinked mentions</p>
            {/if}
          {/if}
        </ContextPane>
        </div>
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

  /* kind dividers = the shared SigilDivider element */

  .attr-key-header {
    display: flex;
    align-items: center;
    /* no left padding: the group's accordion caret column-aligns with the
       link/embed rows' ref-toggle carets below (both 20px Caret slots at x=0);
       edge-to-edge: the hover wash fills the whole header (no rounded-pill inset
       or inter-group margin gap) */
    padding: 3px 10px 3px 0;
    cursor: pointer;
  }

  .attr-key-header:hover {
    /* the subtle overlay, NOT --wb-accent-color-light: the type text's fallback
       tier resolves to the same token — text painted its own background */
    background-color: var(--wb-hover-bg);
  }

  .attr-type {
    font-size: 0.75em;
    color: var(--wb-text-color);
    font-weight: 600;
  }

  .attr-key-header:hover .attr-type {
    /* the graph's reftype cascade, on hover: declared t.attr.toml color
       (--hover-reftype, set literal per-type) -> the attr kind color as TEXT
       (--wb-link-attr is a LINE color — too faint bare, so blend it toward the
       text color for guaranteed contrast in both themes) */
    color: var(--hover-reftype, color-mix(in srgb, var(--wb-link-attr) 40%, var(--wb-text-color)));
  }

  .attr-count {
    margin-left: auto;
    font-size: 0.7em;
    color: var(--wb-accent-text-color);
    opacity: 0.7;
    padding-right: 2px;
  }

  .attr-children {
    /* deep enough that a child row's dot clears the header's chip + name column —
       at 12px the two read as siblings. Tracks the header's left edge (now 0):
       children keep the same +14 relative offset the 24px gave against the old
       10px-padded header. */
    padding-left: 14px;
  }

  /* full-bleed: pull the child rows' hover wash back out to the pane edge; the
     padding re-indents the row content so text stays put */
  .attr-children :global(.acc-row) {
    margin-left: -14px;
    padding-left: 14px;
  }

  .sub-empty {
    margin: 2px 0 4px;
    padding-left: 26px;
    font-size: 0.75em;
    font-style: italic;
    color: var(--wb-accent-text-color);
    opacity: 0.6;
  }
</style>
