import { twine } from '@wikibonsai/synth-core';

/**
 * a jump-to-line request TARGETED at a specific editor item: with multiple panes, only the
 * surface showing `itemId` takes it, through navigate.takeJump
 */
export interface PendingJump {
  itemId: string;
  line: number;   // 1-indexed (CM doc.line)
}

/**
 * the 1-indexed line the surface showing `myItemId` should jump to: the pending jump's line when
 * it targets that item and carries a real line, else `null`. Pure: the whole routing decision
 * lives here (navigate.takeJump asks it), unit-testable without the editor/DOM
 */
export function jumpLineFor(pending: PendingJump | null, myItemId: string): number | null {
  return pending && pending.itemId === myItemId && pending.line > 0 ? pending.line : null;
}

/**
 * the 1-indexed source line of the heading a `#header` fragment targets, or `null`
 * when nothing matches. Slug-compared (twine.slugify), so a slug fragment and the raw
 * heading text both resolve; fence/setext handling rides twine.getHeaders. getHeaders
 * lines are 0-indexed, pendingJump/CM are 1-indexed, so this returns `line + 1`. Pure
 */
export function headerToLine(content: string, header: string): number | null {
  const want: string = twine.slugify(header);
  if (!want) return null;
  const match: twine.HeaderMatch | undefined =
    twine.getHeaders(content).find((h: twine.HeaderMatch): boolean => twine.slugify(h.text) === want);
  return match ? match.line + 1 : null;
}

/**
 * whether a `#header` fragment (slug or free text) matches any of a node's indexed heading
 * texts — the caudex-contents twin of headerToLine. A header-level invalid link is
 * `!hasHeader(node.data.headers, fragment)`: classified from caudex CONTENTS, never node
 * state. Slug-compared (functional markdown-text ⇄ slug conversion). Pure
 */
export function hasHeader(headers: string[] | undefined | null, header: string): boolean {
  const want: string = twine.slugify(header);
  if (!want) return false;
  return (headers ?? []).some((h: string): boolean => twine.slugify(h) === want);
}

/** the caudex shape the header-invalid classifier needs: a filename lookup to headers */
export interface HeaderLookup {
  find(key: string, value: string): { data?: { headers?: string[] } } | null | undefined;
}

/**
 * THE header-invalid classifier, shared by every surface (editor decoration, nav click,
 * preview post-pass): the target file is LIVE but `header` matches none of its indexed
 * headings. Pre-scan (no caudex) or no node → false: never classify what can't be read
 * (the file-zombie gate owns a missing node)
 */
export function makeIsInvalidHeader(getCdx: () => HeaderLookup | null | undefined): (filename: string, header: string) => boolean {
  return (filename: string, header: string): boolean => {
    const cdx: HeaderLookup | null | undefined = getCdx();
    if (!cdx) return false;
    const node = cdx.find('filename', filename);
    return node ? !hasHeader(node.data?.headers, header) : false;
  };
}

/**
 * THE render-parser `resolveMkdnHeader` option, caudex-backed: true = heading exists
 * (slug-matched), false = valid file / invalid header (parsers render the two-anchor
 * split), undefined = no index truth (pre-scan / unknown node — parsers render
 * unchanged, never guessing). The three-valued sibling of makeIsInvalidHeader
 */
export function makeResolveMkdnHeader(getCdx: () => HeaderLookup | null | undefined): (filename: string, header: string) => boolean | undefined {
  return (filename: string, header: string): boolean | undefined => {
    const cdx: HeaderLookup | null | undefined = getCdx();
    if (!cdx) return undefined;
    const node = cdx.find('filename', filename);
    if (!node) return undefined;
    return hasHeader(node.data?.headers, header);
  };
}

/**
 * the heading whose source line is `line0` (0-indexed, as twine.getHeaders reports), or
 * null. The inverse of headerToLine; the editor's heading-rename triggers (right-click a
 * heading line, the referenced-header gutter glyph) share it. Fence/setext aware. Pure
 */
export function headingAtLine(content: string, line0: number): twine.HeaderMatch | null {
  return twine.getHeaders(content).find((h: twine.HeaderMatch): boolean => h.line === line0) ?? null;
}
