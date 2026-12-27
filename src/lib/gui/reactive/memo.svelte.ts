/**
 * memoDerive — a memoized derived value: recompute `compute()` only when `key()`
 * changes (Object.is), NOT on every reactive tick that touches an unrelated dependency.
 *
 * This is the Phase-1 primitive of the reactivity arc (see `_roadmap/design--reactivity.md`):
 * the app re-runs 30+ derives on every global `caudexRevision` bump; most produce the same
 * value most of the time. `memoDerive` defangs that by gating the expensive compute behind a
 * cheap key that reflects the derive's REAL inputs — a keystroke that edits body text no
 * longer re-runs a derive whose inputs didn't change.
 *
 * Correctness contract (the one sharp edge): the KEY must cover every input `compute()`
 * reads. A key that misses an input shows STALE data (worse than slow). So:
 *   - key on the derive's real inputs (a relation-scoped revision, an id, a filename) — not
 *     the global counter (that defeats the point) and not a value the key can't see change;
 *   - when unsure, err toward a coarser key (more recompute) or prefer lazy compute, which
 *     has zero key risk.
 *
 * When Phase 2 (scoped-invalidation on caudex change-events) lands, these keys become the
 * subscription filters — so writing a correct key here is writing that contract down early.
 *
 * Usage (in a .svelte component or another .svelte.ts):
 *   const treeMemo = memoDerive(() => $caudexRevision, () => synth.caudex.describeRef(name));
 *   // …later, reactively: treeMemo.value
 */

const UNINIT: unique symbol = Symbol('memo-uninit');

export function memoDerive<T>(key: () => unknown, compute: () => T): { readonly value: T } {
  let prevKey: unknown = UNINIT;
  let cached: T;
  // $derived.by re-runs whenever a dependency read inside it changes — which here is
  // whatever `key()` reads (ideally a narrow, relation-scoped signal). On each run we only
  // call the expensive `compute()` when the key actually changed; otherwise we return the
  // cached value (same reference → downstream derives/DOM don't update either).
  const value = $derived.by((): T => {
    const k: unknown = key();
    if (!Object.is(k, prevKey)) {
      prevKey = k;
      cached = compute();
    }
    return cached;
  });
  return {
    get value(): T {
      return value;
    },
  };
}
