<script lang="ts" module>
  /** the surface the harness hands back to the spec via `onapi` */
  export interface MemoHarnessApi {
    /** the current memoized value (an object, so identity across skips is observable) */
    value: () => { n: number };
    /** how many times compute() has ACTUALLY run (a plain side counter, not reactive) */
    computes: () => number;
    /** drive the underlying reactive input `a` — the memo KEY is floor(a / 10), so
     *  small bumps re-run the derived but leave the key equal (exercising the guard);
     *  crossing a decade changes the key and forces a recompute. */
    setA: (a: number) => void;
  }
</script>

<script lang="ts">
  /**
   * Test fixture for memoDerive: `a` is a reactive input; the memo KEY is a coarse
   * projection of it (`floor(a / 10)`). Changing `a` within a decade re-runs the
   * derived (a is read by key()) but yields the SAME key — so compute must be
   * skipped and the cached reference returned. Crossing a decade changes the key.
   */
  import { memoDerive } from '$lib/gui/reactive/memo.svelte';

  interface Props {
    onapi: (api: MemoHarnessApi) => void;
    initialA?: number;
  }
  let { onapi, initialA = 0 }: Props = $props();

  // a mount harness seeds initial state from the prop
  // svelte-ignore state_referenced_locally
  let a: number = $state(initialA);
  let computes: number = 0; // NON-reactive: writing $state inside a derived is illegal

  const memo = memoDerive(
    () => Math.floor(a / 10),
    (): { n: number } => {
      computes += 1;
      return { n: a };
    },
  );

  // onapi is a mount callback, invoked once by design
  // svelte-ignore state_referenced_locally
  onapi({
    value: (): { n: number } => memo.value,
    computes: (): number => computes,
    setA: (next: number): void => {
      a = next;
    },
  });
</script>
