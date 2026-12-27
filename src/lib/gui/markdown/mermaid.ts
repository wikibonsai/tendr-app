/**
 * shared lazy mermaid pipeline — ONE module instance for every surface (the preview
 * pane's blocks, the live editor's SVG widgets), so diagrams look identical across modes.
 * Each render runs in the page theme of the moment it was asked for (`<html data-theme>`,
 * state/theme-paint.ts): a dark palette theme renders mermaid's dark theme.
 *
 * Lazy AND optional: nothing is fetched until a diagram is actually present,
 * and if the dep is absent the callers no-op (source stays visible)
 */

import palette from '@wikibonsai/hue-styles/palette.json';
import { log } from '$lib/system/logger';

const mlog = log.scope('mermaid');

/** the mermaid theme a diagram renders in */
export type MermaidTheme = 'dark' | 'default';

let lib: any = null;
let tried: boolean = false;
let renderSeq: number = 0;
/** mermaid reads its theme from global config when a render runs, so renders run one at a time */
let renderQueue: Promise<string | null> = Promise.resolve(null);

/**
 * source(+theme) → svg — live-mode rebuilds run per selection change, so
 * unchanged diagrams must never re-render (mermaid render is expensive)
 */
const svgCache: Map<string, string> = new Map();
const SVG_CACHE_MAX = 50;

/** the mermaid theme for the page theme: dark for every palette theme flagged dark */
export function pageMermaidTheme(): MermaidTheme {
  const id: string | null = document.documentElement.getAttribute('data-theme');
  const themes: Record<string, { dark: boolean }> = palette.themes;
  return ((id !== null) && themes[id]?.dark) ? 'dark' : 'default';
}

function mermaidConfig(theme: MermaidTheme): Record<string, unknown> {
  return { startOnLoad: false, securityLevel: 'strict', theme };
}

export async function getMermaid(): Promise<any | null> {
  if (!tried) {
    tried = true;
    try {
      lib = (await import(/* @vite-ignore */ 'mermaid')).default;
      lib.initialize(mermaidConfig(pageMermaidTheme()));
    } catch (e: unknown) {
      // tried once per session: callers leave the source visible from here on
      lib = null;
      mlog.warn('mermaid could not load; diagrams show their source:', e);
    }
  }
  return lib;
}

/**
 * render one diagram to SVG (cached) in the current page theme. null = lib absent
 * OR bad diagram — the caller keeps the raw source visible either way
 */
export async function renderMermaidSvg(source: string): Promise<string | null> {
  const theme: MermaidTheme = pageMermaidTheme();
  const key: string = `${theme}:${source}`;
  const hit: string | undefined = svgCache.get(key);
  if (hit !== undefined) return hit;
  const rendered: Promise<string | null> = renderQueue.then((): Promise<string | null> => renderIn(theme, key, source));
  renderQueue = rendered;
  return rendered;
}

/** one queued render: set the theme, render, cache */
async function renderIn(theme: MermaidTheme, key: string, source: string): Promise<string | null> {
  const mermaid = await getMermaid();
  if (!mermaid) return null;
  try {
    mermaid.initialize(mermaidConfig(theme));
    const { svg } = await mermaid.render(`mermaid-diagram-${++renderSeq}`, source);
    if (svgCache.size >= SVG_CACHE_MAX) svgCache.clear();
    svgCache.set(key, svg);
    return svg;
  } catch (e: unknown) {
    mlog.debug('diagram did not render; its source stays:', e);
    return null;
  }
}
