import { describe, it, expect } from 'vitest';
import { PHASE_PANES, PANE_ORDER_VERSION, resolvePaneOrder } from '$lib/gui/tools/context/pane-order';

describe('ContextPhase pane order', () => {

  it('default order is zombies → isolates → orphans → spurs (reversed)', () => {
    // zombies on top, spurs on the bottom
    expect([...PHASE_PANES]).toEqual(['zombies', 'isolates', 'orphans', 'spurs']);
    expect(PHASE_PANES[0]).toBe('zombies');
    expect(PHASE_PANES[PHASE_PANES.length - 1]).toBe('spurs');
  });

  describe('resolvePaneOrder', () => {

    it('falls back to the default order when nothing is saved', () => {
      expect(resolvePaneOrder(PHASE_PANES, {})).toEqual([...PHASE_PANES]);
    });

    it('returns a fresh array (not the shared PHASE_PANES reference)', () => {
      const resolved = resolvePaneOrder(PHASE_PANES, {});
      expect(resolved).not.toBe(PHASE_PANES);
    });

    it('discards a saved order lacking the current version (stale prior default)', () => {
      // the OLD default, saved before the version bump — must be discarded so the
      // new default order takes effect.
      const stale = { paneOrder: ['spurs', 'orphans', 'isolates', 'zombies'] };
      expect(resolvePaneOrder(PHASE_PANES, stale)).toEqual([...PHASE_PANES]);
    });

    it('discards a saved order stamped with a mismatched version', () => {
      const stale = {
        paneOrder: ['spurs', 'orphans', 'isolates', 'zombies'],
        paneOrderV: PANE_ORDER_VERSION - 1,
      };
      expect(resolvePaneOrder(PHASE_PANES, stale)).toEqual([...PHASE_PANES]);
    });

    it('restores a current-version order that is a valid permutation (user reorder)', () => {
      const userOrder = ['spurs', 'zombies', 'orphans', 'isolates'];
      const saved = { paneOrder: userOrder, paneOrderV: PANE_ORDER_VERSION };
      expect(resolvePaneOrder(PHASE_PANES, saved)).toEqual(userOrder);
    });

    it('discards a current-version order of the wrong length', () => {
      const saved = { paneOrder: ['spurs', 'orphans'], paneOrderV: PANE_ORDER_VERSION };
      expect(resolvePaneOrder(PHASE_PANES, saved)).toEqual([...PHASE_PANES]);
    });

    it('discards a current-version order with a foreign/unknown pane', () => {
      // e.g. a ContextRefs order that would match no section and render nothing
      const saved = { paneOrder: ['spurs', 'orphans', 'isolates', 'attrs'], paneOrderV: PANE_ORDER_VERSION };
      expect(resolvePaneOrder(PHASE_PANES, saved)).toEqual([...PHASE_PANES]);
    });

    it('ignores a non-array saved order', () => {
      const saved = { paneOrder: 'spurs,orphans', paneOrderV: PANE_ORDER_VERSION };
      expect(resolvePaneOrder(PHASE_PANES, saved)).toEqual([...PHASE_PANES]);
    });

  });

});
