/** the expand-all / collapse-all "pulse" a list or tree view hands its child accordions */
export interface BulkPulse {
  /** bumped on every expandAll/collapseAll — the signal children react to */
  readonly seq: number;
  /** which way the latest pulse went */
  readonly mode: 'expand' | 'collapse';
  expandAll(): void;
  collapseAll(): void;
}

/**
 * createBulkPulse — the expand-all / collapse-all "pulse" shared by list/tree views
 * (ContextPhase, Search, ContextRefs). A view's bulk buttons (BulkToggles) call
 * expandAll/collapseAll; child accordions watch `seq` (bumped every call, so even
 * expand→expand re-fires) + `mode` and apply it.
 *
 * Views with EXTRA bulk work (ContextRefs also clears its local collapse sets) call
 * these for the pulse and do their extra work alongside
 */
export function createBulkPulse(initial: 'expand' | 'collapse' = 'collapse'): BulkPulse {
  let seq: number = $state(0);
  let mode: 'expand' | 'collapse' = $state(initial);
  return {
    get seq(): number { return seq; },
    get mode(): 'expand' | 'collapse' { return mode; },
    expandAll(): void { mode = 'expand'; seq++; },
    collapseAll(): void { mode = 'collapse'; seq++; },
  };
}

/**
 * the persistence sink a row writes its expand bit to: the `set` of tool-view-state's
 * RowToggle, declared here so reactive/ needs no tools/ import
 */
export interface RowPersist {
  set(expanded: boolean): void;
}

/**
 * reactive inputs + expand accessors a row hands the latch; the scalar inputs are thunks so
 * the `$effect` tracks them, and `expanded`/`setExpanded` keep the row's own `$state` local
 */
export interface BulkPulseRowIO {
  bulkSeq: () => number;
  bulkMode: () => 'expand' | 'collapse';
  /** whether an 'expand' pulse can apply yet (a count still resolving defers it) */
  expandable: () => boolean;
  expanded: () => boolean;
  setExpanded: (expanded: boolean) => void;
  /** per-row persistence (usePaneRowToggle) — null when the pane can't persist */
  rowToggle?: RowPersist | null;
}

export interface BulkPulseRow {
  /**
   * manual expand/collapse: flip the row, drop any pending pulse (a manual action
   * wins over a not-yet-applied bulk pulse), and persist the new state
   */
  toggle(): void;
}

/**
 * useBulkPulseRow — the consumer side of the bulk pulse, shared by every accordion row
 * (ContextItem, ContextList). Applies the toolbar's expand/collapse-all pulse to a
 * virtualized row, latching two non-obvious fixes so they can't drift between copies:
 *
 *  1. seed appliedSeq at 0 (NOT -1): a fresh pane mounts at bulkSeq 0 = "no pulse yet",
 *     so mount doesn't apply the default collapse over the row's PERSISTED expand state.
 *     Rows scrolled into view later still see a higher seq and adopt the pulse.
 *  2. an 'expand' pulse is held PENDING until `expandable` is true — a pulse landing
 *     during a transient non-expandable moment (refs mid-rebuild) would otherwise be
 *     consumed and stick the row collapsed (the "expand-all auto-collapses" bug).
 *     Reading `expandable()` each run re-fires the effect once it flips true
 */
export function useBulkPulseRow(io: BulkPulseRowIO): BulkPulseRow {
  let appliedBulkSeq: number = 0;
  let pendingBulk: 'expand' | 'collapse' | null = null;
  $effect(() => {
    const seq: number = io.bulkSeq();
    if (seq !== appliedBulkSeq) {
      appliedBulkSeq = seq;
      pendingBulk = io.bulkMode();
    }
    if (pendingBulk === 'collapse') {
      pendingBulk = null;
      io.setExpanded(false);
      io.rowToggle?.set(false);
    } else if (pendingBulk === 'expand' && io.expandable()) {
      pendingBulk = null;
      io.setExpanded(true);
      io.rowToggle?.set(true);
    }
  });
  return {
    toggle(): void {
      const next: boolean = !io.expanded();
      pendingBulk = null;
      io.setExpanded(next);
      io.rowToggle?.set(next);
    },
  };
}
