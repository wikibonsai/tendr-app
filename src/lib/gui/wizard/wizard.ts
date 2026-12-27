/**
 * wizard selection/navigation math (non-component) — the round-robin nav + the pinned
 * "Create new document" terminal slot + "what does the current index mean", kept out of
 * the component so it's unit-testable without Svelte/Tauri. File-mode result ranking
 * (`rankFileHits`) lives here for the same reason.
 *
 * Document CREATION moved down to `@wikibonsai/ripple-sync` (pure planners) and is
 * reached through `fileOps.createDoc` (the executor; so links, wizard, daily, file tree, and
 * knowtree all share one path). The component calls `fileOps.createDoc(name, { doctype })`
 */

/**
 * the wizard's two create paths meet here: a typed name carrying a doctype PREFIX (e.g.
 * `i.foo`) auto-detects that doctype, so "Create new document" creates it directly instead
 * of opening the picker. Longest matching prefix wins; null → no prefix, use the picker
 */
export function detectPrefixDoctype(
  name: string,
  doctypes: Record<string, { prefix?: string }>,
): { doctype: string; prefix: string } | null {
  let best: { doctype: string; prefix: string } | null = null;
  for (const [dt, opts] of Object.entries(doctypes)) {
    const p: string | undefined = opts.prefix;
    if (p && name.startsWith(p) && (best === null || p.length > best.prefix.length)) {
      best = { doctype: dt, prefix: p };
    }
  }
  return best;
}

// ─────────────────────────── file-mode ranking ───────────────────────────

/** one file-mode row: a caudex note (or zombie), or a non-markdown vault file */
export type FileHit = { filename: string; uri: string; zombie: boolean; file: boolean };

/** match tiers, best first */
const RANK_EXACT: number = 0;
const RANK_PREFIXED_EXACT: number = 1;
const RANK_STARTS_WITH: number = 2;
const RANK_CONTAINS: number = 3;

/** a plain file's name keeps its extension; a note's filename is already the stem */
function hitStem(hit: FileHit): string {
  const name: string = hit.filename.toLowerCase();
  const dot: number = name.lastIndexOf('.');
  return hit.file && dot > 0 ? name.slice(0, dot) : name;
}

function matchRank(stem: string, term: string, doctypes: Record<string, { prefix?: string }>): number {
  if (stem === term) return RANK_EXACT;
  const prefixed: { doctype: string; prefix: string } | null = detectPrefixDoctype(stem, lowerPrefixes(doctypes));
  const bare: string = prefixed ? stem.slice(prefixed.prefix.length) : stem;
  if (prefixed && bare === term) return RANK_PREFIXED_EXACT;
  if (stem.startsWith(term) || bare.startsWith(term)) return RANK_STARTS_WITH;
  return RANK_CONTAINS;
}

function lowerPrefixes(doctypes: Record<string, { prefix?: string }>): Record<string, { prefix?: string }> {
  const out: Record<string, { prefix?: string }> = {};
  for (const [dt, opts] of Object.entries(doctypes)) out[dt] = { prefix: opts.prefix?.toLowerCase() };
  return out;
}

/**
 * order file-mode hits by how well the name matches `term` (case-insensitive): exact
 * name, then exact after a doctype prefix (`i.read`), then starts-with, then contains.
 * Zombies stay last; within a tier, shorter names first, then notes before plain files.
 * Returns a new array
 */
export function rankFileHits(
  hits: FileHit[],
  term: string,
  doctypes: Record<string, { prefix?: string }>,
): FileHit[] {
  const t: string = term.trim().toLowerCase();
  const keyed: { hit: FileHit; rank: number; len: number }[] = hits.map((hit: FileHit) => {
    const stem: string = hitStem(hit);
    return { hit, rank: matchRank(stem, t, doctypes), len: stem.length };
  });
  // zombies sink unless their name is an exact match
  const sinks = (k: { hit: FileHit; rank: number }): number => Number(k.hit.zombie && k.rank > RANK_PREFIXED_EXACT);
  keyed.sort((a, b) =>
               (sinks(a) - sinks(b))
               || (a.rank - b.rank)
               || (Number(a.hit.zombie) - Number(b.hit.zombie))
               || (a.len - b.len)
               || (Number(a.hit.file) - Number(b.hit.file))
             );
  return keyed.map((k: { hit: FileHit }): FileHit => k.hit);
}

// ─────────────────────────── selection / navigation ───────────────────────────
// The round-robin nav math + the pinned "Create new document" terminal slot + the
// template-picker dispatch — "what does the current index mean".

export type WizardMode = 'file' | 'content' | 'metadata' | 'command';

export interface WizardNavState {
  createPicking: boolean;  // in the doctype/template picker sub-state
  mode: WizardMode;
  fileCount: number;       // # of file results (file mode)
  doctypeCount: number;    // # of creatable doctypes (picker)
  resultCount: number;     // # of results for content/metadata/command modes
}

/** total navigable slots. File mode adds ONE for the pinned "Create new document" footer */
export function navCount(s: WizardNavState): number {
  if (s.createPicking) return s.doctypeCount;
  if (s.mode === 'file') return s.fileCount + 1;
  return s.resultCount;
}

/** round-robin step (wraps around); returns 0 when there's nothing to navigate */
export function stepIndex(current: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  return (current + delta + count) % count;
}

export type WizardTarget =
  | { kind: 'file'; index: number }
  | { kind: 'create-footer' }
  | { kind: 'doctype'; index: number }
  | { kind: 'result'; index: number }   // content / metadata / command
  | null;

/** what the current highlighted index resolves to — drives Enter/click dispatch */
export function resolveTarget(s: WizardNavState, index: number): WizardTarget {
  if (s.createPicking) {
    return index >= 0 && index < s.doctypeCount ? { kind: 'doctype', index } : null;
  }
  if (s.mode === 'file') {
    if (index === s.fileCount) return { kind: 'create-footer' }; // the terminal footer slot
    return index >= 0 && index < s.fileCount ? { kind: 'file', index } : null;
  }
  return index >= 0 && index < s.resultCount ? { kind: 'result', index } : null;
}
