/**
 * ref-row builders for the context views — one row per linked FILE, carrying its
 * precise occurrences (type/header/position per ref; position anchors the
 * reference accordion, see ContextItem).
 *
 * NB: caudex backlinks()/backembeds() strip `position`, so back-side rows read
 * the occurrence lists off each SOURCE node's own `.links`/`.embeds` (which keep
 * position — distinct positions are distinct occurrences)
 */
import { caudex } from '@wikibonsai/synth-core';


export interface RefOccurrence {
  position?: number;
  type?: string;
  header?: string;
}

export interface RefRow {
  filename: string;          // the linked file — the row's link cell
  detail?: string;           // secondary text (headers)
  /**
   * the refs' distinct reftype names — rendered as their OWN spans (each hovers
   * to its reftype color; see DocItem), not baked into the detail string
   */
  types?: string[];
  contentFilename: string;   // the file whose TEXT holds the occurrences
  refs: RefOccurrence[];
  /**
   * attr-contributed type names (positionless) — merged into `types` alongside
   * the refs' own types by finishRefRows
   */
  attrTypes?: Set<string>;
}

/**
 * fill each row's types + detail from its refs: distinct type names land in
 * `types` (rendered as hoverable spans), headers keep their `#` in `detail`
 */
function finishRefRows(rows: Map<string, RefRow>): RefRow[] {
  for (const row of rows.values()) {
    const types = new Set<string>(row.attrTypes ?? []);
    const headers = new Set<string>();
    for (const r of row.refs) {
      if (r.type) types.add(r.type);
      if (r.header) headers.add('#' + r.header);
    }
    row.types = types.size > 0 ? [...types] : undefined;
    row.detail = [...headers].join(' ') || undefined;
  }
  return [...rows.values()];
}

/** fore rows: the ACTIVE node's own occurrence lists — context lives in the active file */
export function foreRefRows(
  cdx: any,
  node: any,
  activeFilename: string,
  field: 'links' | 'embeds',
): RefRow[] {
  const rows = new Map<string, RefRow>();
  for (const occ of ((node[field] ?? []) as any[])) {
    const tgt = cdx.get(occ.id, { payload: caudex.QUERY_TYPE.NODE });
    const fname = tgt?.data?.filename || occ.id;
    let row = rows.get(fname);
    if (!row) {
      row = { filename: fname, contentFilename: activeFilename, refs: [] };
      rows.set(fname, row);
    }
    row.refs.push({ position: occ.position, type: occ.type || undefined, header: occ.header });
  }
  return finishRefRows(rows);
}

/** back rows: source ids via the inverse index, occurrences off each source node */
export function backRefRows(
  cdx: any,
  targetId: string,
  field: 'links' | 'embeds',
): RefRow[] {
  const occ = (field === 'links' ? cdx.backlinks(targetId) : cdx.backembeds(targetId)) ?? [];
  const rows = new Map<string, RefRow>();
  for (const o of (occ as any[])) {
    const src = cdx.get(o.id, { payload: caudex.QUERY_TYPE.NODE });
    if (!src) continue;
    const fname = src.data?.filename || o.id;
    if (rows.has(fname)) continue;
    const refs = ((src[field] ?? []) as any[]).filter((l) => l.id === targetId)
                                              .map((l) => ({ position: l.position, type: l.type || undefined, header: l.header }));
    rows.set(fname, { filename: fname, contentFilename: fname, refs });
  }
  return finishRefRows(rows);
}

/**
 * ALL of a target's referencing sources, one row per source file — links +
 * embeds merged (stored positions), plus attr-only sources (positionless —
 * their rows carry empty refs and lean on ContextItem's deriveTarget scan).
 * The ContextPhase accordion: "which files reference this, and where."
 */
export function allBackRefRows(cdx: any, targetId: string): RefRow[] {
  const merged = new Map<string, RefRow>();
  for (const field of ['links', 'embeds'] as const) {
    for (const row of backRefRows(cdx, targetId, field)) {
      const existing = merged.get(row.filename);
      if (existing) {
        existing.refs.push(...row.refs);
      } else {
        merged.set(row.filename, row);
      }
    }
  }
  // attr-only sources (backattrs strips everything but filenames; positions derive)
  const backAttrs = cdx.backattrs(targetId, { payload: 'filename' }) ?? {};
  for (const [type, vals] of Object.entries(backAttrs as Record<string, unknown>)) {
    const names: string[] = vals instanceof Set ? [...vals] as string[]
                          : Array.isArray(vals) ? vals as string[] : [];
    for (const fname of names) {
      let row = merged.get(fname);
      if (!row) {
        row = { filename: fname, contentFilename: fname, refs: [] };
        merged.set(fname, row);
      }
      // attrs contribute their type to the row's detail, but no positioned ref
      (row.attrTypes ??= new Set()).add(type);
    }
  }
  return finishRefRows(merged);
}

/**
 * cheap occurrence count for a target's back-references (index-backed — no row
 * building): drives the phase rows' count badges without paying for expansion
 */
export function backRefCount(cdx: any, targetId: string): number {
  const links = (cdx.backlinks(targetId) ?? []) as any[];
  const embeds = (cdx.backembeds(targetId) ?? []) as any[];
  const attrs = cdx.backattrs(targetId, { payload: 'filename' }) ?? {};
  let attrCount = 0;
  for (const vals of Object.values(attrs as Record<string, unknown>)) {
    attrCount += vals instanceof Set ? vals.size : Array.isArray(vals) ? vals.length : 0;
  }
  return links.length + embeds.length + attrCount;
}
