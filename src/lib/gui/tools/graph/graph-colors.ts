/**
 * graph color config — assembles the treehouze color structure from theme CSS vars +
 * the vault config's doctype/attr maps. Extracted from Graph.svelte; the CSS-var read
 * and the config accessors are injected so the assembly (esp. the doctype/attr → color
 * filtering) is pure and testable without a DOM. linkColorOrigins names where each link
 * color is set, for the toast a bad link color raises (graph-warning.ts)
 */

import type { Colors } from '@wikibonsai/treehouze-viz';

import { adjustDoctypeColor } from '../../doctype-colors';

export interface GraphColorsDeps {
  /** read a theme CSS custom property, trimmed ('' if unset) */
  cssVar: (name: string) => string;
  /** doctype options from t.doc.toml (DocOpts, may carry a color) */
  docTypeOpts: () => Record<string, { color?: string }>;
  /** attr schema from t.attr.toml (only `type = "wiki"` attrs produce graph edges) */
  attrTypeMap: () => Record<string, { type?: string; color?: string }>;
  /** active-theme flag — declared doctype colors are nudged to suit it (see doctype-colors) */
  dark: boolean;
}

export interface GraphColors {
  colors: Colors;
  node: {
    kind: Record<string, string>;
    state: Record<string, string>;
    type: Record<string, string>;
  };
  link: {
    kind: { fam: Record<string, string>; ref: Record<string, string> };
    type: Record<string, string>;
  };
}

/** a link color and where it is set, e.g. `the color of the "cites" attr in t.attr.toml` */
export interface LinkColorOrigin {
  color: string;
  origin: string;
}

/** the theme variables each ref link kind reads */
const LINK_KIND_VARS: { attr: string; link: string; embed: string } = {
  attr: '--wb-link-attr',
  link: '--wb-link-link',
  embed: '--wb-link-embed',
};
/** the theme variable every link falls back to (treehouze's colors.link) */
const LINK_FALLBACK_VAR: string = '--wb-accent-color-light';

export function buildGraphColors(deps: GraphColorsDeps): GraphColors {
  const { cssVar } = deps;
  return {
    colors: {
      // the editor content bg. With no saved `background` control, treehouze picks its control
      // from this color: 'transparent' selects 'none' (a transparent canvas the pane's own
      // background shows through, so an unset var reads right on either theme); any other color
      // selects 'light', which paints it, resolving a var() or non-opaque color through the
      // pane's computed color and then backgroundDark
      background: cssVar('--wb-editor-content-bg') || 'transparent',
      // treehouze's own light/dark pair; backgroundDark is its opaque canvas-erase fallback
      backgroundLight: '#f7f6eb',
      backgroundDark: '#171718',
      text: cssVar('--wb-text-color') || '#e6e1e8',
      // 'none' → treehouze darkens each node color (light); a color → fixed band (dark).
      // the views mirror this via the --wb-node-*-band tokens below.
      band: cssVar('--wb-node-band') || 'none',
      current: cssVar('--wb-node-current') || '#f0c61f',
      link: cssVar(LINK_FALLBACK_VAR) || '#44434d',
      particle: cssVar('--wb-accent-text-color') || '#959396',
    },
    node: {
      kind: {
        doc: cssVar('--wb-node-doc') || '#3e5c50',
        // media nodes ARE fed to the graph (Graph.svelte) and treehouze knows the
        // 'media' kind — but it validates a node's kind against the KEYS of this map,
        // so omitting media here made it "not a valid nodekind".
        media: cssVar('--wb-node-media') || '#26a69a',
        template: cssVar('--wb-node-template') || '#f8f0e3',
      },
      // docstate colors (zombie is the only rendered state for now — see Graph feed)
      state: {
        zombie: cssVar('--wb-node-zombie') || '#959DA5',
      },
      // doctype colors (from t.doc.toml DocOpts.color) — a node whose `type` is a known
      // doctype colors by it; unknown/uncolored doctypes fall back to the kind color.
      type: Object.fromEntries(
        Object.entries(deps.docTypeOpts())
          .filter(([, o]) => typeof o?.color === 'string')
          .map(([name, o]) => [name, adjustDoctypeColor(o.color as string, deps.dark)]),
      ),
    },
    link: {
      // link kind colors (nested: fam = tree axis, ref = web axis). '' falls through
      // treehouze's cascade to colors.link; the --wb-link-* tokens are theme hooks.
      kind: {
        fam: {},
        ref: {
          attr: cssVar(LINK_KIND_VARS.attr) || '',
          link: cssVar(LINK_KIND_VARS.link) || '',
          embed: cssVar(LINK_KIND_VARS.embed) || '',
        },
      },
      // reftypes from the almanac schema (t.attr.toml), mirroring doctypes from
      // t.doc.toml. Only `type = "wiki"` attrs produce graph edges — every wiki attr
      // joins the map (its KEYS are the filter chip list via linktypechips: 'schema');
      // an uncolored one carries '' and falls through to the attr KIND color.
      type: wikiAttrColors(deps),
    },
  };
}

/** each wiki attr in t.attr.toml with its color, '' when it declares none */
function wikiAttrColors(deps: GraphColorsDeps): Record<string, string> {
  return Object.fromEntries(
    Object.entries(deps.attrTypeMap())
      .filter(([, o]) => o?.type === 'wiki')
      .map(([name, o]) => [name, typeof o?.color === 'string' ? o.color : '']),
  );
}

/** each link color the vault or the theme sets, with where it is set in plain words */
export function linkColorOrigins(deps: GraphColorsDeps): LinkColorOrigin[] {
  const attrs: LinkColorOrigin[] = Object.entries(wikiAttrColors(deps))
    .map(([name, color]: [string, string]): LinkColorOrigin => ({ color, origin: `the color of the "${name}" attr in t.attr.toml` }));
  const theme: LinkColorOrigin[] = [...Object.values(LINK_KIND_VARS), LINK_FALLBACK_VAR].map((name: string): LinkColorOrigin => ({ color: deps.cssVar(name), origin: `the theme's ${name} color` }));
  return [...attrs, ...theme].filter((o: LinkColorOrigin): boolean => o.color !== '');
}
