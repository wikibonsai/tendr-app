<script lang="ts" module>
  /** the surface the harness hands back to the spec via `onapi` */
  export interface HarnessApi {
    itemId: string;
    saved: Record<string, any>;
    save: () => void;
    setValue: (value: number) => void;
    showScroller: () => void;
    hideScroller: () => void;
    getScrollEl: () => HTMLDivElement | undefined;
    /** USER scroll: a gesture (wheel) THEN scrollTop + scroll event — real user
     *  scrolls always follow a gesture, and only these persist. */
    scrollTo: (top: number) => void;
    /** PROGRAMMATIC scroll: scrollTop + scroll event with NO preceding gesture
     *  (a follow-reveal / rebuild clamp) — must NOT persist. */
    scrollProgrammatic: (top: number) => void;
    /** a self-persisting accordion row under key 'pane:row-1' */
    rowInitial: boolean;
    rowSet: (expanded: boolean) => void;
    /** a self-persisting opaque blob (subkey 'blob') captured at flush/destroy */
    blobSaved: unknown;
    setBlob: (value: unknown) => void;
    /** a NESTED object in the tool's collect() — mutate a key IN PLACE (like
     *  ContextPhase's `bind:collapsed={collapsedPanes.x}`) to prove the reactive
     *  mirror subscribes to nested props (collect must spread/read them). */
    setNested: (key: string, value: boolean) => void;
    /** clamp the scroller's scrollTop to this max (jsdom has no layout) — lets a
     *  test model a short-then-tall container for restore convergence. */
    setScrollMax: (max: number) => void;
    /** the host's tool id read at init */
    hostToolId: string | undefined;
  }

  /** every harness mounted since the last reset, in mount order: ToolHost
   *  passes a tool only its item id, so the api comes back through here */
  export const harnessApis: HarnessApi[] = [];
</script>

<script lang="ts">
  /**
   * Test fixture for tool-view-state.svelte.ts — a minimal tool, mounted through
   * ToolHost as every tool is (the host gives it its pane id), one piece of tool-collected
   * state (`value`), a LATE-mounted self-persisting scroller (mirrors the
   * virtualized trees, whose scroll element only binds after an async load and
   * is UNBOUND again before onDestroy runs), and one self-persisting row.
   */
  import {
    useHost,
    usePersistedViewState,
    usePaneScrollPersist,
    usePaneRowToggle,
    usePaneBlob,
  } from '$lib/gui/tools/tool-view-state.svelte';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  const hostToolId: string | undefined = useHost()?.tool.id;

  // a mount harness seeds from the initial prop
  // svelte-ignore state_referenced_locally
  const { itemId, saved, save } = usePersistedViewState(
    activeItemId,
    () => ({ value: currentValue, nested: { ...nested } }),
  );

  let currentValue: number = $state(typeof saved.value === 'number' ? saved.value : 0);
  let nested: Record<string, boolean> = $state({ ...(saved.nested ?? {}) });

  let scrollEl: HTMLDivElement | undefined = $state();
  let scrollerVisible: boolean = $state(false);
  // model a clamping scroller: jsdom has no layout, so back scrollTop with a
  // store that clamps to a test-controlled max (short-then-tall content).
  let scrollMax: number = $state(Infinity);
  let scrollStore: number = 0;
  function clampScroller(el: HTMLDivElement): void {
    Object.defineProperty(el, 'scrollTop', {
      get: (): number => scrollStore,
      set: (v: number): void => { scrollStore = Math.min(v, scrollMax); },
      configurable: true,
    });
  }
  usePaneScrollPersist(() => scrollEl);

  const rowToggle = usePaneRowToggle('pane:row-1');

  let blobValue: unknown = $state(undefined);
  const { saved: blobSaved } = usePaneBlob('blob', () => blobValue);

  // published once, at mount
  harnessApis.push({
    itemId,
    saved,
    save,
    setValue: (value: number): void => { currentValue = value; },
    showScroller: (): void => { scrollerVisible = true; },
    hideScroller: (): void => { scrollerVisible = false; },
    getScrollEl: (): HTMLDivElement | undefined => scrollEl,
    scrollTo: (top: number): void => {
      if (!scrollEl) return;
      scrollEl.dispatchEvent(new WheelEvent('wheel'));   // user intent (real scrolls follow a gesture)
      scrollEl.scrollTop = top;
      scrollEl.dispatchEvent(new Event('scroll'));
    },
    scrollProgrammatic: (top: number): void => {
      if (!scrollEl) return;
      scrollEl.scrollTop = top;                          // no gesture — a follow-reveal / clamp
      scrollEl.dispatchEvent(new Event('scroll'));
    },
    rowInitial: rowToggle?.initial ?? false,
    rowSet: (expanded: boolean): void => { rowToggle?.set(expanded); },
    blobSaved,
    setBlob: (value: unknown): void => { blobValue = value; },
    setNested: (key: string, value: boolean): void => { nested[key] = value; },
    setScrollMax: (max: number): void => { scrollMax = max; },
    hostToolId,
  });
</script>

{#if scrollerVisible}
  <div bind:this={scrollEl} use:clampScroller class="harness-scroller"></div>
{/if}
