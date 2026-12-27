<script lang='ts'>
  /**
   * A context-view link row + its reference accordion (Obsidian-style).
   *
   * Wraps the plain DocItem link cell with a collapsible list of the link's
   * PRECISE references — one snippet per occurrence, derived from caudex's
   * `edge.position` (the occurrence's character offset in `contentFilename`'s
   * text). Each snippet shows the ref's own line with the ref highlighted, and
   * up/down arrows reveal more surrounding context one step at a time.
   *
   * Occurrences without a position (older index data) still count in the badge
   * but render no snippet; with no positioned refs at all the row degrades to
   * the plain link cell.
   */
  import { getCaudexSignals, getSynth } from '$lib/gui/context';
  import { usePaneRowToggle } from '$lib/gui/tools/tool-view-state.svelte';
  import { useBulkPulseRow } from '$lib/gui/reactive/bulk-pulse.svelte';
  import { forage } from '@wikibonsai/synth-core';
  import { myco } from '@wikibonsai/synth-core';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import DocItem from './DocItem.svelte';

  export interface RefOccurrence {
    position?: number;
    // explicit mark extent (plain-text mentions have no `]]` to scan for)
    length?: number;
    type?: string;
    header?: string;
  }

  interface Props {
    filename: string;          // the linked file — the row's link cell
    detail?: string;           // secondary text on the cell (headers)
    types?: string[];          // the refs' reftype names — rendered as hoverable
                               // type spans (reftype hover color) in the cell
    // context RESULT rows (links / embeds / backrefs) set this: the title line
    // shows just name + count, and each occurrence entry below carries its own
    // type + header instead. Tags / Search leave it false (cell detail/types stay).
    titleOnly?: boolean;
    contentFilename: string;   // the file whose TEXT holds the occurrences
                               // (backrefs: the source file = `filename`;
                               //  forerefs: the active file)
    refs: RefOccurrence[];
    // positionless refs (wikiATTRS — caudex attrs store no anchor): derive
    // occurrence positions on expand by scanning the content for wikirefs to
    // this target (myco.findRefPositions)
    deriveTarget?: string;
    // UNLINKED mention rows: derive occurrences by scanning the content for
    // plain-text mentions of this name (findUnlinkedMentionPositions honors
    // the pane's match toggles via mentionOpts)
    deriveMention?: string;
    mentionOpts?: forage.UnlinkedMatchOpts;
    // expand-all/collapse-all pulse from the view toolbar. Rows are
    // VIRTUALIZED, so a row mounted after the pulse (scrolled into view) must
    // still adopt it — each row applies the latest seq it hasn't seen yet,
    // then per-row toggling takes back over.
    bulkSeq?: number;
    bulkMode?: 'expand' | 'collapse';
    // when set, snippets are CLICKABLE and open their occurrence (search
    // results: jump to the match's line in the editor)
    onopenoccurrence?: (event: MouseEvent, occ: RefOccurrence, line?: number) => void;
    // stable row identity for SELF-persisted expand state (the pane's
    // `expandedRows` set via usePaneRowToggle): rows are virtualized AND
    // rebuilt whenever their derives recompute, so local state alone dies on
    // every rebuild. Omit (Search's query-scoped rows) → purely local.
    persistKey?: string;
  }

  let { filename, detail, types, titleOnly = false, contentFilename, refs, deriveTarget, deriveMention, mentionOpts, bulkSeq = 0, bulkMode = 'collapse', onopenoccurrence, persistKey }: Props = $props();

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const caudexRevision = caudexCtx.revision;

  // persistKey is the row's mount-time identity; rows rebuild on relation changes
  // svelte-ignore state_referenced_locally
  const rowToggle = usePaneRowToggle(persistKey);
  let expanded: boolean = $state(rowToggle?.initial ?? false);
  // per-occurrence revealed-context window sizes; arrows grow them stepwise.
  // sparse — entries appear on first reveal, absent = the single-line view
  let windows: { above: number; below: number }[] = $state([]);
  const EXPAND_STEP: number = 2;

  let positioned: RefOccurrence[] = $derived(
    refs.filter((r: RefOccurrence) => typeof r.position === 'number'));

  let expandable: boolean = $derived(positioned.length > 0 || Boolean(deriveTarget) || Boolean(deriveMention));

  // manual toggle + the toolbar's expand/collapse-all pulse, via the shared latch
  // (reactive/bulk-pulse — useBulkPulseRow seeds the pulse at 0 and holds an expand
  // until the row is expandable; the two fixes are documented there, once).
  const pulse = useBulkPulseRow({
    bulkSeq: (): number => bulkSeq,
    bulkMode: (): 'expand' | 'collapse' => bulkMode,
    expandable: (): boolean => expandable,
    expanded: (): boolean => expanded,
    setExpanded: (v: boolean): void => { expanded = v; },
    rowToggle,
  });
  const toggle = (): void => pulse.toggle();

  // the occurrences' source text — read lazily (only while expanded), re-read on
  // content changes ($caudexRevision = the content signal)
  let content: string | null = $derived.by(() => {
    if (!expanded) return null;
    void $caudexRevision;
    const uri: string | null = synth.caudex.describeRef(contentFilename).uri;
    if (!uri) return null;
    return synth.caudex.fileContents()[uri] ?? null;
  });

  // stored positions win; positionless rows derive them from the text
  // (attrs: wikiref scan; unlinked mentions: plain-text mention scan)
  let occurrences: RefOccurrence[] = $derived.by(() => {
    if (positioned.length > 0) return positioned;
    if (content === null) return [];
    if (deriveTarget) {
      return myco.findRefPositions(deriveTarget, content)
        .map((p: number) => ({ position: p }));
    }
    if (deriveMention && mentionOpts) {
      return forage.findUnlinkedMentionPositions(deriveMention, content, mentionOpts)
        .map((m: forage.MentionOccurrence) => ({ position: m.position, length: m.length }));
    }
    return [];
  });

  let snippets: (myco.RefSnippet | null)[] = $derived.by(() => {
    if (!expanded || content === null) return [];
    return occurrences.map((r: RefOccurrence, i: number) =>
      myco.sliceRefSnippet({ start: r.position as number, length: r.length },
        windows[i]?.above ?? 0, windows[i]?.below ?? 0, content as string));
  });

  function reveal(i: number, dir: 'above' | 'below'): void {
    const w = windows[i] ?? { above: 0, below: 0 };
    windows[i] = { ...w, [dir]: w[dir] + EXPAND_STEP };
  }

  function resetWindow(i: number): void {
    windows[i] = { above: 0, below: 0 };
  }
</script>

<div class="ref-item">
  <div class="acc-row">
    {#if expandable}
      <Caret open={expanded} label={expanded ? 'hide references' : 'show references'} onclick={toggle} />
    {:else}
      <span class="acc-toggle-spacer"></span>
    {/if}
    <div class="acc-cell">
      <DocItem {filename} detail={titleOnly ? undefined : detail} types={titleOnly ? undefined : types} />
    </div>
    {#if refs.length > 0}
      <span class="acc-count" title="{refs.length} reference{refs.length === 1 ? '' : 's'}">{refs.length}</span>
    {/if}
  </div>
  {#if expanded && (occurrences.length > 0 || deriveTarget || deriveMention)}
    <div class="ref-snippets">
      {#each occurrences as occ, i (i)}
        {@const snip = snippets[i]}
        <div class="ref-snippet">
          {#if snip}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="snippet-text" class:clickable={onopenoccurrence}
              onclick={onopenoccurrence ? (e: MouseEvent) => onopenoccurrence(e, occ, snippets[i]?.refLineNum) : undefined}>
              {#if occ.type || occ.header}
                <div class="snippet-meta">
                  {#if occ.type}<span class="snippet-type" title="linktype">: {occ.type} ::</span>{/if}
                  {#if occ.header}<span class="snippet-header" title="header fragment">#{occ.header}</span>{/if}
                </div>
              {/if}
              {#each snip.above as line, j (j)}
                <div class="ctx-line"><span class="ctx-line-num">{snip.refLineNum - snip.above.length + j}</span><span class="ctx-line-text">{line || ' '}</span></div>
              {/each}
              <div class="ctx-line ref-line"><span class="ctx-line-num">{snip.refLineNum}</span><span class="ctx-line-text">{snip.before}<mark class="ref-mark">{snip.ref}</mark>{snip.after}</span></div>
              {#each snip.below as line, j (j)}
                <div class="ctx-line"><span class="ctx-line-num">{snip.refLineNum + 1 + j}</span><span class="ctx-line-text">{line || ' '}</span></div>
              {/each}
            </div>
            <div class="snippet-arrows">
              <button class="ctx-arrow" disabled={!snip.hasMoreAbove}
                onclick={() => reveal(i, 'above')} title="more context above">
                <svg width="9" height="9" viewBox="0 0 10 10"><path d="M2 6.5l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <button class="ctx-arrow"
                disabled={!(windows[i]?.above || windows[i]?.below)}
                onclick={() => resetWindow(i)} title="reset to the ref line">
                <svg width="9" height="9" viewBox="0 0 10 10"><path d="M2 5h6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              </button>
              <button class="ctx-arrow" disabled={!snip.hasMoreBelow}
                onclick={() => reveal(i, 'below')} title="more context below">
                <svg width="9" height="9" viewBox="0 0 10 10"><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          {:else}
            <div class="snippet-text snippet-missing">reference position unavailable</div>
          {/if}
        </div>
      {:else}
        <div class="ref-snippet">
          <div class="snippet-text snippet-missing">no references found in text</div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ref-item {
    break-inside: avoid;
  }

  /* row shell = the app-level .acc-* accordion classes (app.css) */

  .ref-snippets {
    /* indent under the link cell, guided like the panel's folder bodies */
    margin: 1px 0 3px 23px;
    padding-left: 7px;
    /* same both-themes formula as the toggle outline (--wb-accent-color-dark
       vanishes on dark) */
    border-left: 1px solid color-mix(in srgb, var(--wb-accent-text-color) 55%, transparent);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ref-snippet {
    display: flex;
    align-items: stretch;
    gap: 4px;
    padding: 3px 6px;
    border-radius: 4px;
    /* recessed context-box surface — lighter in the light theme, dark tone kept
       on dark (see --wb-context-box-bg); falls back to the inactive-tab surface */
    background: var(--wb-context-box-bg, var(--tab-inactive-bg, var(--wb-accent-color-dark)));
  }

  .snippet-text {
    flex: 1;
    min-width: 0;
    font-size: 0.78em;
    line-height: 1.45;
    color: var(--wb-accent-text-color);
    overflow-wrap: anywhere;
  }

  .snippet-meta {
    display: block;
    padding: 0.3em 0 0.4em;     /* a little breathing room around the type/header line */
  }

  /* descriptors OF THE LINK (reftype + header fragment), NOT file text — MONOSPACE chips:
     the mono FORM distinguishes them from the prose snippet below. colored off
     --wb-text-color (NOT --wb-link-attr, a LIGHT accent that washed out in light theme and
     read faint in dark), so they stay legible in both themes. type first, then header. */
  .snippet-type,
  .snippet-header {
    display: inline-block;
    padding: 0.05em 0.45em;
    border-radius: 3px;
    background: color-mix(in srgb, var(--wb-text-color) 14%, transparent);
    font-family: monospace;
    font-size: 0.78em;
    color: var(--wb-text-color);
  }

  .snippet-type {
    margin-right: 0.4em;
    font-style: italic;
  }

  .snippet-text.clickable {
    cursor: pointer;
  }

  /* link-context hover = a background wash (consistent with the app-wide hover
     pattern + a clearer "click to jump" affordance), not a text-color shift */
  .snippet-text.clickable:hover {
    background-color: var(--wb-hover-bg);
    border-radius: 4px;
  }

  .ctx-line {
    display: flex;
    gap: 6px;
  }

  /* line-number gutter — matches the search view's .line-num */
  .ctx-line-num {
    color: var(--wb-accent-text-color);
    min-width: 3ch;
    text-align: right;
    flex-shrink: 0;
    font-size: 0.85em;
    font-family: monospace;
    opacity: 0.7;
  }

  .ctx-line-text {
    flex: 1;
    min-width: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .ref-line {
    /* the ref's own sentence sits a touch above the far-context lines but stays
       clearly muted next to the highlighted ref — the LINK is the bright thing.
       theme-tuned via --wb-snippet-text (dark needs a dimmer sentence). */
    color: var(--wb-snippet-text, var(--wb-accent-text-color));
  }

  .ref-mark {
    /* the matched term highlights in the GLOBAL accent — the one --wb-accent drives
       search + context match highlights alike (change the accent, these follow) */
    background: color-mix(in srgb, var(--wb-accent) 22%, transparent);
    color: var(--wb-accent);
    border-radius: 3px;
    padding: 0 1px;
  }

  /* the highlighted ref responds to hover too: a sparse entry (mostly the link, little
     prose) gets no feedback from the line-text hover alone, so the mark itself brightens
     to signal the clickable jump. */
  .snippet-text.clickable:hover .ref-mark {
    background: color-mix(in srgb, var(--wb-accent) 38%, transparent);
  }

  .snippet-missing {
    font-style: italic;
    opacity: 0.6;
  }

  .snippet-arrows {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 2px;
  }

  /* reveal-more arrows ride the universal caret behavior: no box, muted glyph that
     tints to the accent on hover (matches the shared Caret element) */
  .ctx-arrow {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    padding: 0;
    background: none;
    border: none;
    color: var(--wb-accent-text-color);
    cursor: pointer;
  }

  .ctx-arrow:hover:not(:disabled) {
    color: var(--wb-accent);
  }

  .ctx-arrow:disabled {
    opacity: 0.3;
    cursor: default;
  }
</style>
