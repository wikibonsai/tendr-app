/**
 * per-theme tone nudge for DECLARED doctype colors (the `color` authored in t.doc.toml).
 * Those colors are theme-agnostic, so a hue picked to read on a dark canvas can wash out on
 * the light (parchment) theme and vice versa. We darken a touch on light, lighten a touch on
 * dark — the same tone relationship the default greens already have (see accent.ts). Colors
 * that are not plain hex (named colors, `var(...)`, `color-mix(...)`) pass through untouched.
 *
 * Applied at every surface that paints a doctype color from its literal value: the node dot
 * (Node.svelte), the hover tint (hover-highlight.ts), and the graph canvas (graph-colors.ts).
 * CSS-var-based theme tokens (node kind/state defaults) already switch per theme and are left
 * alone — only author-declared literals need this
 */

import { twine, wikirefs } from '@wikibonsai/synth-core';

import { parseHex, toHex, mix } from './color-utils';

/** tone offsets, tunable. light: toward black; dark: toward white */
export const DOCTYPE_LIGHT_DARKEN: number = 0.15;
export const DOCTYPE_DARK_LIGHTEN: number = 0.1;

/** nudge a declared doctype color to suit the active theme; non-hex input returns unchanged */
export function adjustDoctypeColor(color: string, dark: boolean): string {
  const rgb: [number, number, number] | null = parseHex(color.trim());
  if (!rgb) return color;
  return dark
       ? toHex(mix(rgb, 255, DOCTYPE_DARK_LIGHTEN))
       : toHex(mix(rgb, 0, DOCTYPE_LIGHT_DARKEN));
}

// global style injection (the +layout $effect bodies)

/** guard injected values: only safe CSS color literals (both maps are config-sourced) */
const SAFE_CSS_COLOR: RegExp = /^#[0-9a-fA-F]{3,8}$|^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)$|^[a-zA-Z]+$/;

/**
 * upsert the one global <style> these rules live in (component-scoped styles can't
 * reach the CodeMirror surface or the rendered-preview HTML)
 */
function upsertGlobalStyle(id: string, cssText: string): void {
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = cssText;
}

/**
 * emit `--wb-doctype-<slug>` custom props + `.doctype__<slug> { color }` rules from
 * `t.doc.toml` `DocOpts.color`, so editor/rendered wikilinks (which already carry the
 * `doctype__<slug>` class) and the view dots (which read the var) tint by doctype.
 * Takes + returns the active-slug set so a removed color (e.g. commented out in
 * t.doc.toml) clears its var and the dot falls back — the caller's $effect holds it
 */
export function applyDoctypeColorStyles(
  opts: Record<string, { color?: string }>,
  dark: boolean,
  prevSlugs: Set<string>,
): Set<string> {
  const root: HTMLElement = document.documentElement;
  const rules: string[] = [];
  const activeSlugs: Set<string> = new Set();
  for (const [name, o] of Object.entries(opts ?? {})) {
    const color: string | undefined = o?.color?.trim();
    if (!color || !SAFE_CSS_COLOR.test(color)) continue;
    const slug: string = twine.slugify(name);
    activeSlugs.add(slug);
    // nudge the declared color to the active theme (matches the Node dot / hover tint /
    // graph node — one adjustment at every surface that paints a declared doctype color)
    const tuned: string = adjustDoctypeColor(color, dark);
    // (1) set the var on :root for the INLINE dot styles (`var(--wb-doctype-*)`) —
    // setProperty reliably invalidates inline `var()` users, unlike replacing a
    // <style>'s textContent (the "needs a jostle" bug).
    root.style.setProperty(`--wb-doctype-${slug}`, tuned);
    // (2) emit a LITERAL-color class rule for the editor / rendered wikilink TEXT.
    // The `, .doctype__<slug> *` descendant + `!important` mirror the zombie rule:
    // the editor's link TEXT (`WikiLinkTarget`) is tagged `tags.labelName` and gets
    // its OWN syntax color on an inner span, which beats a color merely inherited
    // from the outer doctype span — so we must colour the descendants with
    // `!important` to win. Literal (not `var()`) so the rule text changes on every
    // edit → forces WebKit to re-apply it (a static var-based rule leaves it stale).
    const cls: string = wikirefs.buildClass('doctype', name);
    rules.push(`.${cls}, .${cls} * { color: ${tuned} !important; }`);
  }
  // clear vars for doctypes that lost their color since the last run
  for (const old of prevSlugs) {
    if (!activeSlugs.has(old)) root.style.removeProperty(`--wb-doctype-${old}`);
  }
  upsertGlobalStyle('wb-doctype-colors', rules.join(''));
  return activeSlugs;
}

/**
 * the doctype fn's twin for ATTR TYPES: emit `--wb-reftype-<slug>` custom props +
 * `.reftype__<slug>` / `.key__<slug>` color rules from `t.attr.toml` `color` — the SAME
 * source the graph's link cascade reads (Graph.svelte link.type), so ONE reftype -> one
 * color across editor type tokens, rendered attrbox dts, graph links, and the context
 * views' Edge chips. Both classes per name (one class per SURFACE — wikirefs attrboxes
 * emit `reftype__`, caml attrboxes emit `key__`; the injected stylesheet does the join)
 */
export function applyReftypeColorStyles(
  map: Record<string, { color?: string }>,
  prevSlugs: Set<string>,
): Set<string> {
  const root: HTMLElement = document.documentElement;
  const rules: string[] = [];
  const activeSlugs: Set<string> = new Set();
  for (const [name, o] of Object.entries(map ?? {})) {
    const color: string | undefined = o?.color?.trim();
    if (!color || !SAFE_CSS_COLOR.test(color)) continue;
    const slug: string = twine.slugify(name);
    activeSlugs.add(slug);
    // var for the surfaces that read one (Edge chips); literal rules for the
    // editor / rendered TEXT — same shape + reasoning as applyDoctypeColorStyles.
    root.style.setProperty(`--wb-reftype-${slug}`, color);
    rules.push(`.reftype__${slug}, .reftype__${slug} * { color: ${color} !important; }`);
    rules.push(`.key__${slug}, .key__${slug} * { color: ${color} !important; }`);
  }
  for (const old of prevSlugs) {
    if (!activeSlugs.has(old)) root.style.removeProperty(`--wb-reftype-${old}`);
  }
  upsertGlobalStyle('wb-reftype-colors', rules.join(''));
  return activeSlugs;
}
