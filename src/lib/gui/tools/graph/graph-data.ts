/**
 * caudex -> treehouze InputNode[] — the caudex-specific extraction that feeds
 * buildData (treehouze/data). treehouze owns the generic assembly (edge
 * resolution, neighbors, lineage, dangling-prune) over a PLAIN shape; this owns the
 * domain half: walk the index, map kind/state/phase + doctype, filter stray
 * non-markdown non-media nodes, and collect out-edges (fam/attr/link/embed) as raw
 * target ids (treehouze resolves ids -> labels).
 *
 * Pure + framework-free, so it unit-tests without a Svelte mount
 */

import { caudex } from '@wikibonsai/synth-core';
import { kernel } from '@wikibonsai/synth-core';
import type { InputNode } from '@wikibonsai/treehouze-viz/data';
import { log } from '$lib/system/logger';

const glog = log.scope('graph');

export function caudexToGraphNodes(
  cdx: caudex.Caudex | null,
  resolveDocType: (filename: string, uri?: string) => string | undefined,
): InputNode[] {
  if (!cdx) return [];
  const allNodes = cdx.nodes({ payload: caudex.QUERY_TYPE.NODE }) as caudex.Node[];
  if (!allNodes) return [];

  // phase() throws on a node unbound from the graph ctx: the node renders without a phase
  const safePhase = (n: caudex.Node): string | undefined => {
    try {
      return n.phase();
    } catch (e: unknown) {
      glog.debug(`phase unavailable for '${n.data?.filename ?? n.id}' (node unbound):`, e);
      return undefined;
    }
  };

  const out: InputNode[] = [];
  for (const n of allNodes) {
    // skip stray non-markdown nodes (config.toml / t.doc.toml). Real docs have a `.md`
    // uri; zombies have no uri; MEDIA nodes are deliberate graph citizens.
    const uri: string | undefined = n.data?.uri;
    if (uri && !/\.md$/i.test(uri) && n.kind !== kernel.TERM.CONCEPT.NODE.KIND.MEDIA) continue;

    const label: string = n.data?.filename || n.id;
    const zombie: boolean = n.state() === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE;

    const edges: NonNullable<InputNode['edges']> = [];
    if (n.children) for (const childId of n.children) edges.push({ target: childId, kind: 'fam' });
    if (n.attrs) {
      for (const [attrType, targetIds] of Object.entries(n.attrs)) {
        for (const targetId of targetIds as Set<string>) edges.push({ target: targetId, kind: 'attr', type: attrType });
      }
    }
    if (n.links) for (const link of n.links) edges.push({ target: link.id, kind: 'link', type: link.type });
    if (n.embeds) for (const embed of n.embeds) edges.push({ target: embed.id, kind: 'embed' });

    out.push({
      id: n.id,
      label,
      kind: n.kind === kernel.TERM.CONCEPT.NODE.KIND.MEDIA ? 'media' : 'doc',
      type: zombie ? undefined : resolveDocType(label, uri),
      state: zombie ? 'zombie' : 'live',
      phase: safePhase(n),
      edges,
    });
  }
  return out;
}
