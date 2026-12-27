import type { GraphDim } from '@wikibonsai/treehouze-viz';

import { isGraphDim } from './graph-ctrls';

/**
 * the graph's initial dimension (2d / 3d / vr) when a Graph mounts — in a multiplex
 * pane OR in zen.
 *
 * The dim is SHARED across the pane <-> zen transition (a 2D graph stays 2D in zen; VR
 * stays VR), so both read the persisted control-panel dim, else '2d'. `zen` is accepted
 * but ignored: VR is a deliberate switch in the control panel
 */
export function resolveGraphDim(_zen: boolean, savedDim: string | null | undefined): GraphDim {
  return isGraphDim(savedDim) ? savedDim : '2d';
}
