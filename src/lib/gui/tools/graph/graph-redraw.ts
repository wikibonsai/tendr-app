/**
 * graph redraw with its failure told to the user. treehouze's draw can throw (a lost WebGL
 * context, data the renderer rejects), and both of the app's redraw callers run outside any
 * Svelte handler: the control panel's sync button and the autosync timer. One standing
 * failure (interact/toast.ts `standing`) covers both: the first failed redraw shows one toast
 * and logs the error with its stack, repeats while it lasts stay quiet (a timer ticking into
 * the same fault is one signal), and a redraw that works clears it
 */
import type { StandingFailure } from '$lib/gui/interact/toast';

export interface GraphRedrawDeps<Data> {
  /** the treehouze draw over the live graph (Graph.svelte's drawPreserving); throws when it cannot draw */
  draw: (data: Data) => void;
  /** the standing 'graph-draw' failure (toasts.standing) */
  failure: StandingFailure;
}

/** build the redraw: true when the draw landed, false when its failure was reported instead */
export function createGraphRedraw<Data>(deps: GraphRedrawDeps<Data>): (data: Data) => boolean {
  return (data: Data): boolean => {
    try {
      deps.draw(data);
    } catch (e: unknown) {
      // the user sees the failure once per run of failures; the logger carries the stack
      deps.failure.fail(e);
      return false;
    }
    deps.failure.clear();
    return true;
  };
}
