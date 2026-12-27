/**
 * the context views' data, read from the index. Each loader is one synchronous read; the views
 * run them off the render path (reactive/async-load), so a tool switch paints before any of
 * them runs. The unlinked loader is a full-vault text scan (synth-core forage), so the refs
 * views key it apart from the cheaper ref reads
 */
import type * as synthesis from '@wikibonsai/synth-core';
import type { caudex, forage } from '@wikibonsai/synth-core';

import { backRefRows, foreRefRows, type RefRow } from './ref-rows';
import { log } from '$lib/system/logger';

/** which direction a refs view reads: the active doc's own refs, or the refs to it */
export type Lens = 'fore' | 'back';

/** one lens's references for the active doc */
export interface RefsData {
  /** attr type -> the filenames under it */
  attrs: Record<string, string[]>;
  links: RefRow[];
  embeds: RefRow[];
}

/** the phase panes' members, as filenames */
export interface PhaseData {
  spurs: string[];
  orphans: string[];
  isolates: string[];
  zombies: string[];
}

/** the lens's references for `filename`; none when there is no index, no active doc, or no node */
export function loadRefs(synth: synthesis.Synth, filename: string, lens: Lens): RefsData {
  const cdx: caudex.Caudex | null = synth.caudex.inst();
  if (!cdx || !filename) return { attrs: {}, links: [], embeds: [] };
  const node: caudex.Node | undefined = cdx.find('filename', filename);
  if (!node) return { attrs: {}, links: [], embeds: [] };
  if (lens === 'fore') {
    return {
      // {payload:'filename'} resolves each attr target to its filename
      attrs: cdx.foreattrs(node.id, { payload: 'filename' }) as Record<string, string[]>,
      links: foreRefRows(cdx, node, filename, 'links'),
      embeds: foreRefRows(cdx, node, filename, 'embeds'),
    };
  }
  return {
    attrs: cdx.backattrs(node.id, { payload: 'filename' }) as Record<string, string[]>,
    links: backRefRows(cdx, node.id, 'links'),
    embeds: backRefRows(cdx, node.id, 'embeds'),
  };
}

/**
 * the lens's unlinked mentions for `filename`: back, the other files that name it without a
 * ref; fore, the other files its own body names without a ref
 */
export function loadUnlinked(synth: synthesis.Synth, filename: string, lens: Lens, opts: forage.UnlinkedMatchOpts): string[] {
  if (!filename) return [];
  const stopPerf: (detail?: string) => void = log.scope('context').time(lens === 'back' ? 'unlinkedMentions' : 'foreUnlinkedMentions');
  const mentions: string[] = lens === 'back'
                           ? synth.caudex.unlinkedMentions(filename, opts)
                           : synth.caudex.foreUnlinkedMentions(filename, opts);
  stopPerf(`${mentions.length} unlinked`);
  return mentions;
}

/**
 * the phase panes from ONE phases() walk (each per-phase query re-runs that same full walk),
 * plus zombies (a state, not a phase); none without an index
 */
export function loadPhase(synth: synthesis.Synth): PhaseData {
  const cdx: caudex.Caudex | null = synth.caudex.inst();
  if (!cdx) return { spurs: [], orphans: [], isolates: [], zombies: [] };
  const cells: Record<string, string[]> = cdx.phases({ payload: 'filename' }) as Record<string, string[]>;
  return {
    spurs: cells['spur'] ?? [],
    orphans: cells['orphan'] ?? [],
    isolates: cells['isolate'] ?? [],
    zombies: (cdx.zombies({ payload: 'filename' }) as string[]) ?? [],
  };
}
