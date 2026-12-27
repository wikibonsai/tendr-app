<script lang='ts'>
  import { twine } from '@wikibonsai/synth-core';

  /**
   * The edge glyph, Node.svelte's twin for RELATIONS: a short link stroke
   * colored by REFTYPE the way the node dot colors by doctype — read from the
   * SAME `--wb-reftype-<slug>` CSS var the editor type-tokens / rendered attrbox
   * dts use (one color source; injected in +layout from `t.attr.toml`), falling
   * back through the graph's own link cascade (attr kind color -> plain link
   * color) when the reftype declares none. No resolution: the reftype NAME is
   * given by the surface that renders the chip (an attr group's type header).
   * Wrap in `EdgeLink` for the "show links in graph" affordance.
   */

  interface Props {
    reftype: string;
    title?: string;
  }

  let { reftype, title = 'Show links in graph' }: Props = $props();

  let slug: string = $derived(twine.slugify(reftype));
  // the graph's link color cascade, chip-side: declared reftype color
  // (--wb-reftype-*) -> the DEFAULT link grey. The default matches what the
  // graph RENDERS for an uncolored link: dark themes declare
  // --wb-edge-link-default at treehouze's 53% link alpha (lighter than the
  // solid band); light themes leave it undefined and keep the solid kind-color
  // cascade (attr kind -> plain link color).
  const DEFAULT_STROKE: string =
    'var(--wb-edge-link-default, var(--wb-link-attr, var(--wb-accent-color-light)))';
  let strokeColor: string = $derived(
    slug ? `var(--wb-reftype-${slug}, ${DEFAULT_STROKE})` : DEFAULT_STROKE);
  // the endpoint circles wear the node dot's BAND treatment (Node.svelte's ring
  // formula): dark themes declare --wb-node-band-fixed (fixed grey); light
  // themes leave it undefined, so the fallback DARKENS the link's own color
  // (mix 30% black === treehouze's darkenHex(color, 0.7))
  let nodeFill: string = $derived(
    `var(--wb-node-band-fixed, color-mix(in srgb, ${strokeColor}, black 30%))`);
</script>

<span class="edge-glyph" {title} style={`color: ${strokeColor}; --edge-node-fill: ${nodeFill};`}>
  <!-- a mini graph edge: two endpoint nodes + the connecting stroke — nodes
       band-accented, the stroke IS the reftype color -->
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <circle cx="2" cy="8" r="1.4" style="fill: var(--edge-node-fill);" />
    <circle cx="8" cy="2" r="1.4" style="fill: var(--edge-node-fill);" />
    <path d="M2.9 7.1L7.1 2.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
  </svg>
</span>

<style>
  /* leads the reftype name it belongs to — the node dot's glyph-before-name
     grammar (Node.svelte's margin, mirrored) */
  .edge-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-right: 6px;
  }
</style>
