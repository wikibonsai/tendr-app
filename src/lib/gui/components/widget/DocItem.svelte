<script lang='ts'>
  import { kernel } from '@wikibonsai/synth-core';
  import type { Readable } from 'svelte/store';
  import { getCaudexSignals, getVaultConfig, getSettings, getSynth, getIsDark } from '$lib/gui/context';
  import { doctypeHoverStyle, reftypeHoverStyle } from '$lib/gui/interact/hover-highlight';
  import { wikirefs } from '@wikibonsai/synth-core';

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const config = getVaultConfig();
  const settings = getSettings();
  const isDark: Readable<boolean> = getIsDark();
  import SmartLink from '$lib/gui/components/element/WikiLink.svelte';
  import NodeLink from '$lib/gui/components/element/NodeLink.svelte';
  import Node from '$lib/gui/components/element/Node.svelte';

  interface Props {
    filename: string;
    label?: string;       // display text (defaults to filename)
    detail?: string;      // secondary text (headers, etc.)
    types?: string[];     // reftype names — each hovers to its reftype color
                          // (t.attr.toml `color`, matching the editor's type-token
                          // highlight + the graph's link color)
    onopen?: (newTab: boolean) => void; // custom open (e.g. jump to an occurrence)
  }

  let { filename, label, detail, types, onopen }: Props = $props();

  // per-type hover tint (hover-highlight.ts) — keyed on $config for live reload
  let typeHover = $derived.by(() => {
    void $config;
    return (type: string): string => reftypeHoverStyle(synth.config, type);
  });

  // canonical docstate (describeRef → state) so void ≠ zombie — the state INPUT to the dot's
  // Motif, scoped to webRevision so it recomputes on a state flip, not on every keystroke. The
  // dot's branch/leaf/color now derives from the DOCTYPE via motif (inside Node), so no
  // structural branch flag is threaded from here.
  const webRevision = caudexCtx.webRevision;
  let isZombie: boolean = $derived.by(() => {
    void $webRevision;
    return synth.caudex.describeRef(filename).state === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE;
  });

  // display label — the note's title or its filename, per the global linkDisplay setting
  // (the SAME resolver the editor crumbs + preview + live mode use). title from describeRef
  // (webRevision-scoped so it refreshes on a title edit); mode from settings. An explicit
  // `label` prop still wins (e.g. a custom occurrence label).
  let displayName: string = $derived.by(() => {
    void $webRevision; void $settings;
    return wikirefs.getHtmlTextResolver((f: string) => synth.caudex.describeRef(f).title, () => ($settings as Settings).wikilinks?.linkDisplay)(filename);
  });

  // hover text tints to this note's doctype color (see hover-highlight.ts)
  let hoverStyle: string = $derived.by(() => {
    void $config;
    return doctypeHoverStyle(synth.config, filename, isZombie, $isDark);
  });
</script>

<div class="context-item" class:zombie={isZombie} style={hoverStyle}>
  <!-- the dot is the "show in graph" affordance, kept OUTSIDE the SmartLink so
       hovering it shows no note preview (previewing the note is the name's job).
       Click the dot → jump to the graph centered on this node. -->
  <NodeLink {filename}>
    <Node {filename} {isZombie} />
  </NodeLink>
  <!-- the name opens the note in the editor + shows the hover preview -->
  <SmartLink {filename} {onopen}>
    <span class="item-name">{label || displayName}</span>
    {#if types && types.length > 0}
      <!-- the "type:" label is dropped to save space — it lives in the hover
           title; the type names cap at half the row and scroll on overflow so a
           long list never squeezes the filename -->
      <span class="item-types" title={`type: ${types.join(', ')}`}>
        {#each types as type, i (type)}
          <span class="item-type" style={typeHover(type)}>{type}</span>{#if i < types.length - 1}<span class="item-type-sep">,</span>{/if}
        {/each}
      </span>
    {/if}
    {#if detail}
      <span class="item-detail">{detail}</span>
    {/if}
  </SmartLink>
</div>

<style>
  .context-item {
    display: flex;
    align-items: center;
    /* 6px left pad = the row gap, so caret → dot → name are evenly spaced */
    padding: 5px 6px;
    margin: 1px 0;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.85em;
    color: var(--wb-view-link);
    gap: 6px;
    break-inside: avoid;
  }

  /* even spacing is the row GAP's job now — drop the dot's own trailing margin */
  .context-item :global(.node-dot) { margin-right: 0; }

  .context-item:hover {
    background-color: var(--wb-hover-bg);
    color: var(--hover-doctype, var(--wb-syntax-wiki));
  }

  .context-item.zombie {
    color: var(--wb-view-zombie);
  }

  .context-item.zombie:hover {
    color: var(--wb-accent);
  }

  /* SmartLink (the name/detail wrapper) fills the row so the name ellipsizes and
     the detail keeps its margin-left:auto right-alignment. */
  .context-item :global(.smart-link) {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
  }

  /* the node status-dot (color + band) now lives in the shared Node.svelte component. */

  /* the filename grows to fill and ellipsizes — it always keeps its space since
     the type block is capped at half the row (below) */
  .item-name {
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  /* type names: at most half the row, horizontally scrollable on overflow (thin
     hidden scrollbar) so a long type list scrolls instead of squeezing the name */
  .item-types {
    flex: 0 1 auto;
    max-width: 50%;
    margin-left: 6px;   /* same unit as the caret/icon/text gap */
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
    opacity: 0.7;
    white-space: nowrap;
    overflow-x: auto;
    scrollbar-width: none;              /* firefox: hide bar, keep scroll */
  }
  .item-types::-webkit-scrollbar { display: none; }

  .item-type,
  .item-type-sep {
    flex: 0 0 auto;                     /* don't shrink → overflow scrolls */
  }

  /* each reftype name hovers to its declared color — the same t.attr.toml
     `color` the editor's type tokens and the graph's links wear (fallback: the
     attr-key-header's kind-color mix) */
  .item-type:hover {
    color: var(--hover-reftype, color-mix(in srgb, var(--wb-link-attr) 40%, var(--wb-text-color)));
    opacity: 1;
  }

  .item-detail {
    flex: 0 0 auto;
    margin-left: 6px;   /* same unit as the caret/icon/text gap */
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
    white-space: nowrap;
    opacity: 0.7;
  }
</style>
