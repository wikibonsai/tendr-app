<script lang='ts'>
  import type { almanac } from '@wikibonsai/synth-core';

import type { Readable } from 'svelte/store';
import { getVaultConfig, getSynth, getIsDark } from '$lib/gui/context';
  import { adjustDoctypeColor } from '$lib/gui/doctype-colors';

  const config = getVaultConfig();
  const synth = getSynth();
  const isDark: Readable<boolean> = getIsDark();

  /**
   * The node presentation marker, shared across views (Knowtree, Context, Wizard, …) so a node
   * looks identical everywhere. Its look — the colored status dot — is resolved ONCE by almanac
   * (`config.resolveMotif`) via the cascade state ⊃ kind ⊃ type, and applied here as
   * `motif.classes` + `motif.color` + `motif.muted`. A zombie is `wb-state--zombie` (muted grey),
   * media is `wb-kind--media`, the index doctype is `wb-type--index` (THE branch), any other
   * doctype is `wb-type--<doctype>` (defaulting to `wb-type--doc`); a doctype that declares a
   * COLOR fills the dot with it (overriding the class default). The band (ring) is theme-aware
   * (`--wb-node-*-band`). Wrap in `NodeLink` for "show in graph".
   *
   * NB: the doctype ICON (`motif.icon`) is intentionally NOT rendered here — the compact
   * tree/context marker stays a colored dot (an emoji on every row reads far too heavy). The
   * almanac.Motif still carries the icon for surfaces that want it.
   */

  interface Props {
    filename: string;
    // the node's docstate — the STATE INPUT to the cascade (the parent computes it via
    // describeRef). zombie precedes doctype; the dot's whole appearance then derives from the
    // returned almanac.Motif, NOT from this flag directly. (Branch-ness is doctype-level now — the
    // `index` doctype IS the branch — so no structural isBranch is threaded here.)
    isZombie: boolean;
    // bump to force a re-resolve when a node's state changes without a filename change
    // (e.g. a zombie gets filled into a live doc).
    rev?: number;
    title?: string;
  }

  let { filename, isZombie, rev = 0, title = 'Show in graph' }: Props = $props();

  // the resolved presentation — the ONE source for the dot's classes/color/muted, via almanac's
  // cascade. depends on config so it fills in once `t.doc.toml` loads, and on `rev` for state
  // flips (zombie → live).
  let motif: almanac.Motif = $derived.by(() => {
    void rev; void $config;
    return synth.config.resolveMotif(filename, { state: isZombie ? 'zombie' : 'live' });
  });
  // center fill = the doctype's configured color when declared, overriding the class default
  // (wb-type--index/doc/…). The band DARKENS it (mix 30% black === treehouze's darkenHex 0.7),
  // unless a dark theme fixes it grey.
  let dotStyle: string = $derived.by(() => {
    const color: string | undefined = motif.color;
    if (!color) return '';
    // nudge the declared doctype color to the active theme (darker on light, lighter on dark) so
    // author-picked hues sit right on each surface; the band re-derives from the nudged color.
    const tuned: string = adjustDoctypeColor(color, $isDark);
    return `background-color: ${tuned};`
      + ` box-shadow: 0 0 0 2px var(--wb-node-band-fixed, color-mix(in srgb, ${tuned}, black 30%));`;
  });
</script>

<span
  class="node-dot {motif.classes.join(' ')}"
  {title}
  class:muted={motif.muted}
  style={dotStyle}
></span>

<style>
  /* dot center = color; the ring is the "band" — a theme-aware shade (see the `--wb-node-*-band`
     light/dark rules in app.css), NOT doctype-colored. The `wb-*` classes ARE the motif cascade
     output (state ⊃ kind ⊃ type); the rules below give the structural DEFAULT color per class
     (pointing at the `--wb-node-*` theme tokens), which an inline `motif.color` overrides when a
     doctype declares one. Order matters: the more specific tiers (index / media / zombie) follow
     `wb-type--doc` so they win at EQUAL specificity (single class on .node-dot). */
  .node-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; margin-right: 6px; }
  /* type tier — the doctype default (leaf) then the index doctype (branch) */
  .node-dot.wb-type--doc { background-color: var(--wb-node-doc); box-shadow: 0 0 0 2px var(--wb-node-doc-band); }
  .node-dot.wb-type--index { background-color: var(--wb-node-index); box-shadow: 0 0 0 2px var(--wb-node-index-band); }
  /* kind tier — media short-circuits the doctype (lights up once callers pass `kind`) */
  .node-dot.wb-kind--media { background-color: var(--wb-node-media); box-shadow: 0 0 0 2px var(--wb-node-media-band, color-mix(in srgb, var(--wb-node-media), black 30%)); }
  /* state tier — zombie precedes everything (muted grey) */
  .node-dot.wb-state--zombie { background-color: var(--wb-node-zombie); box-shadow: 0 0 0 2px var(--wb-node-zombie-band); }
  .node-dot.muted { opacity: 0.5; }
</style>
