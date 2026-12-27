/**
 * caudex store: Svelte writable signals fed by core callback notifications.
 *
 * Components subscribe here for loading, ready, and revision changes, and call
 * synth.caudex for everything else. `treePending` is true while a tree build waits on
 * the settle window (compose's `treeSettle`); `treeRevision` moves when that build lands
 */

import { writable } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';

/** the signals, made before compose: their onChange goes in as `onIndex` */
export function createCaudexSignals() {
  const loading = writable<boolean>(false);
  const ready = writable<boolean>(false);
  const lastIndexed = writable<number>(0);
  const revision = writable<number>(0);
  // relation-scoped signals: bump only on knowtree structural (re)build / real web-edge
  // change — views key on these instead of `revision` to skip per-edit recompute
  // (see design--reactivity.md).
  const treeRevision = writable<number>(0);
  const webRevision = writable<number>(0);
  const treePending = writable<boolean>(false);

  return {
    loading, ready, lastIndexed, revision, treeRevision, webRevision, treePending,
    onChange: (state: synthesis.CaudexState): void => {
      loading.set(state.loading);
      ready.set(state.ready);
      lastIndexed.set(state.lastIndexed);
      revision.set(state.revision);
      treeRevision.set(state.treeRevision);
      webRevision.set(state.webRevision);
      treePending.set(state.treePending);
    },
  };
}
