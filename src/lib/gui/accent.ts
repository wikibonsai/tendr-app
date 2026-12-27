/**
 * the settable ACCENT — Appearance's "accent color" recolors the app's
 * default-green highlight family in one move: the base --wb-accent (focus runner,
 * selection/search washes, Create CTA, save indicator), the FALLBACK link/node
 * green --wb-syntax-wiki (wikilinks, node dots, and every
 * `var(--hover-doctype, var(--wb-syntax-wiki))` fallback — colors DECLARED in
 * t.doc.toml / t.attr.toml always win), and on dark the interactive tokens
 * whose defaults ARE the brand green (--wb-hover-color = the cursor,
 * --wb-active-accent + its tab wash). Light retints its active-tab pair too
 * (its default is grass-green); only the gold --wb-hover-color stays — that one
 * is genuinely non-green by design.
 *
 * Overrides exist ONLY while a color is set: with the setting empty, no custom
 * props are written and the palette/theme values apply byte-exact. Tone
 * offsets (darker link on light, brighter mark on dark) are computed here in
 * JS, mirroring the relationships the default greens have
 */

import { parseHex, toHex, mix, relativeLuminance } from './color-utils';

/** every prop this module may write — cleared wholesale on unset/change */
const ACCENT_PROPS: readonly string[] = [
  '--wb-accent',
  '--wb-accent-fg',
  '--wb-syntax-wiki',
  '--wb-snippet-mark',
  '--wb-hover-color',
  '--wb-active-accent',
  '--wb-accent-hover-bg',
];

/**
 * --wb-accent-fg: the label color on an --wb-accent fill (Create/primary CTAs).
 * White reads on a dark/medium accent; a LIGHT accent (gold/cream) needs dark ink or
 * the label vanishes. The 0.5 luminance cutoff reproduces the palette's hardcoded
 * choices — both brand greens (L≈0.30 / 0.40) stay white, gold (≈0.52) + cream (≈0.84)
 * flip to a dark, lightly accent-tinted ink. A runtime override must derive this too,
 * else a custom light accent would leave white-on-white (the palette's per-theme
 * literal only covers the shipped accents)
 */
const ACCENT_FG_LUMINANCE_CUTOFF: number = 0.5;

function accentForeground(rgb: [number, number, number]): string {
  return relativeLuminance(rgb) > ACCENT_FG_LUMINANCE_CUTOFF
       ? toHex(mix(rgb, 0, 0.85))   // 85% toward black — a dark ink that keeps the accent's hue
       : '#ffffff';
}

/** the custom-prop override family for a chosen accent ({} when unset/invalid) */
export function accentOverrides(color: string | null | undefined, dark: boolean): Record<string, string> {
  if (!color) return {};
  const rgb = parseHex(color.trim());
  if (!rgb) return {};
  const c: string = toHex(rgb);
  if (!dark) {
    // light's greens sit darker than the accent so they read on the parchment
    // (mirrors #16a34a / #43a047 vs #22c55e)
    const darkened: string = toHex(mix(rgb, 0, 0.15));
    return {
      '--wb-accent': c,
      '--wb-accent-fg': accentForeground(rgb),
      '--wb-syntax-wiki': darkened,
      // the active-tab pair: light's --wb-active-accent default is grass-GREEN
      // (unlike the gold --wb-hover-color) — it must follow the accent, and its
      // wash re-derives live (its palette literal was flattened from green)
      '--wb-active-accent': darkened,
      '--wb-accent-hover-bg': `color-mix(in srgb, ${darkened} 20%, var(--wb-box-background))`,
    };
  }
  return {
    '--wb-accent': c,
    '--wb-accent-fg': accentForeground(rgb),
    '--wb-syntax-wiki': c,
    // dark's sigil-active/snippet mark brightens off the base (mirrors #4ade80)
    '--wb-snippet-mark': toHex(mix(rgb, 255, 0.25)),
    '--wb-hover-color': c,
    '--wb-active-accent': c,
    // the active-tab wash re-derives live (its palette literal was flattened
    // FROM the default green, so it must follow a custom accent)
    '--wb-accent-hover-bg': `color-mix(in srgb, ${c} 22%, var(--wb-accent-color-light))`,
  };
}

/**
 * apply (or clear) the accent on the document root — call on startup + whenever
 * the setting or the dark flag changes
 */
export function applyAccent(color: string | null | undefined, dark: boolean): void {
  const root: HTMLElement = document.documentElement;
  for (const prop of ACCENT_PROPS) root.style.removeProperty(prop);
  const overrides: Record<string, string> = accentOverrides(color, dark);
  for (const [prop, value] of Object.entries(overrides)) root.style.setProperty(prop, value);
}
