/**
 * GUI wikilink render helpers — the small view-layer bits that sit alongside the
 * core wikiref contract. The resolution/description logic (resolveLink,
 * describeRef, makeDescribeRef, the RefDescriptor types, …) lives in
 * core/wikilink.ts — import those from there. This file is only the shared "click
 * to create" copy and fname-recovery off a rendered anchor (both DOM/UI-specific)
 */
import { twine, wikirefs } from '@wikibonsai/synth-core';

/** copy shown when hovering / offering to create a zombie (or missing) link target */
export const CREATE_HINT: string = 'click to create';

/** the slice of a rendered anchor element the fname recovery needs */
export interface PreviewLinkEl {
  getAttribute(name: string): string | null;
  textContent: string | null;
}

/**
 * a rendered-anchor target: the recovered filename + the `#header` fragment it
 * carried (markdown-it-wikirefs appends `#${slug}` to body-link hrefs), or null
 */
export interface PreviewLinkRef {
  filename: string;
  header: string | null;
}

/**
 * raw target recovery off a rendered preview anchor's attributes (may still carry a
 * `#header` fragment). Sources, in priority order:
 *   1. `data-wiki-fname` — an explicit fname on app-built wiki elements.
 *   2. `data-href`       — markdown-it-wikirefs anchors (body links). markdownit-setup
 *      emits the VERBATIM fname as the href path (no slugging), so this
 *      round-trips exactly. (The old un-kebab here — `-` → ` ` — manufactured
 *      nonexistent names for kebab-case filenames: clicks "created" instead of
 *      opening, hover resolved to a zombie.) MEDIA hrefs are Tauri asset URLs
 *      (the one resolveHtmlHref serves embeds' <img src> too, so they can't
 *      round-trip the fname) — recover it from the decoded path's basename.
 * Zombie/invalid links render bracketed with no href: see refFromText
 */
function recoverLinkTarget(link: PreviewLinkEl): string | null {
  const explicit: string | null = link.getAttribute('data-wiki-fname');
  if (explicit) return explicit;
  const href: string | null = link.getAttribute('data-href');
  if (href) {
    if (URL.canParse(href)) {
      try {
        const base: string = twine.basename(decodeURIComponent(href)).trim();
        if (base) return base;
      } catch (e: unknown) {
        // a malformed percent-encoding falls through to the text sources
        if (!(e instanceof URIError)) throw e;
      }
    } else {
      return href.startsWith('/') ? href.slice(1) : href;
    }
  }
  return null;
}

/**
 * the first wikiref in a zombie/invalid link's bracketed text, parsed by wikirefs
 * (so `[[fname#header|label]]` reads the way the syntax does), or null
 */
function refFromText(text: string): PreviewLinkRef | null {
  const ref: wikirefs.ScannedFileName | undefined = wikirefs.scan(text).filenames[0];
  return ref ? { filename: ref.filename.text, header: ref.header?.text || null } : null;
}

/**
 * recover the target filename + `#header` fragment from a rendered preview anchor,
 * or null when nothing is recoverable. Media basenames have no fragment
 */
export function previewLinkRef(link: PreviewLinkEl): PreviewLinkRef | null {
  const raw: string | null = recoverLinkTarget(link);
  if (raw === null) return refFromText(link.textContent ?? '');
  const hash: number = raw.indexOf('#');
  return hash >= 0
       ? { filename: raw.slice(0, hash), header: raw.slice(hash + 1) || null }
       : { filename: raw, header: null };
}

/**
 * the target filename of a rendered preview anchor (the `#header` fragment dropped),
 * or null. Thin wrapper over previewLinkRef for filename-only callers
 */
export function previewLinkFname(link: PreviewLinkEl): string | null {
  return previewLinkRef(link)?.filename ?? null;
}
