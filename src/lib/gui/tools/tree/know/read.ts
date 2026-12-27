/**
 * the knowtree's one read: cmd.tree's answer, its refusal as the error, and its
 * diagnostics as the grouped list the status badge's popover shows (the cli's text)
 */

import * as synthesis from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

/** one node of cmd.tree's answer */
export type TreeNode = kernel.CmdReturns<'tree'>['nodes'][number];

export interface TreeRead {
  tree: kernel.CmdReturns<'tree'> | null;
  /** the refusal, in the command's own words */
  error: string | null;
  /** the diagnostics as grouped text; null when there are none */
  warn: string | null;
}

/** the index as the view sees it: the caudex signals plus its build error */
export interface IndexStatus {
  loading: boolean;
  ready: boolean;
  /** the index's refusal or failed build (indexError); null when there is none */
  error: string | null;
}

/**
 * whether the view waits on the index (the loader) instead of reading the tree. A build
 * running or not yet begun waits; a refused or failed one carries an error, so the view
 * reads and its refusal shows
 */
export function awaitsIndex(index: IndexStatus): boolean {
  return index.loading || (!index.ready && index.error === null);
}

/** a refused index is the file tree's to explain; the knowtree only points there */
export const INDEX_REFUSED: string = 'the index is refused: see the file tree';

export async function readTree(cmd: Pick<kernel.Cmds, 'tree'>): Promise<TreeRead> {
  try {
    const tree: kernel.CmdReturns<'tree'> = await cmd.tree();
    const warn: string | null = tree.diagnostics.length > 0 ? synthesis.formatDiagnostics(tree.diagnostics) : null;
    return { tree, error: null, warn };
  } catch (e) {
    // errors-as-data: the refusal is what the view shows in its error slot
    if ((e as { rule?: string }).rule === synthesis.RULE.indexRefused) {
      return { tree: null, error: INDEX_REFUSED, warn: null };
    }
    return { tree: null, error: e instanceof Error ? e.message : String(e), warn: null };
  }
}
