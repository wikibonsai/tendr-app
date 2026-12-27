/**
 * hover-highlight tints — sync a node/type element's HOVER text color to its semantic
 * color. Each returns an inline `style` string setting a custom property that a surface
 * pairs with a `:hover { color: var(--hover-*, <fallback>) }` rule, so hovering tints the
 * text to that node's doctype (or that ref/attr type's reftype) color, falling back to the
 * surface's normal hover color when none is declared. The color is resolved LITERAL — a
 * custom property whose value is itself a `var()` doesn't reliably resolve in WebKit.
 * Reactive callers should depend on the config store so these recompute on a config edit.
 *
 * Used by the tool views that render node/ref rows: doctype tint in Knowtree, Context
 * (DocItem), the editor breadcrumb bars, Tags (via DocItem), and the Wizard; reftype tint
 * in the Context refs (DocItem + ContextRefs)
 */

import type { almanac } from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

import { adjustDoctypeColor } from '../doctype-colors';

// doctype tint

interface DoctypeHoverConfig {
  resolveMotif: (filename: string, node: { state: kernel.NodeState }) => almanac.Motif;
}

/**
 * filename → `--hover-doctype: <color>` (the doctype's declared color, nudged to the active
 * theme so it matches the node dot; `''` when the doctype has no color or the target is a
 * zombie — docstate precedes doctype). The whole cascade, INCLUDING the zombie short-circuit,
 * is resolved by almanac's `resolveMotif`, so the "what color is this node?" decision lives in
 * ONE place (not re-derived here). `dark` is the active-theme flag; callers pass `$isDark`
 */
export function doctypeHoverStyle(
  config: DoctypeHoverConfig,
  filename: string,
  isZombie: boolean = false,
  dark: boolean = false,
): string {
  const motif: almanac.Motif = config.resolveMotif(filename, { state: isZombie ? 'zombie' : 'live' });
  return motif.color ? `--hover-doctype: ${adjustDoctypeColor(motif.color, dark)};` : '';
}

// reftype tint

interface ReftypeHoverConfig {
  resolveRefMotif: (reftype: string) => almanac.Motif;
}

/**
 * ref/attr type → `--hover-reftype: <color>` (the type's color from the almanac schema,
 * t.attr.toml — the same source the graph's link cascade reads; `''` when none). Resolved
 * via `resolveRefMotif`, the reftype twin — one color code path with the doctype tint
 */
export function reftypeHoverStyle(
  config: ReftypeHoverConfig,
  reftype: string,
): string {
  const motif: almanac.Motif = config.resolveRefMotif(reftype);
  return motif.color ? `--hover-reftype: ${motif.color};` : '';
}
