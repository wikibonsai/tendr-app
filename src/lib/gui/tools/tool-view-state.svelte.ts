/**
 * persisted per-pane view state — two layers over the tool-state registry:
 *
 * 1. `usePersistedViewState` — per-TOOL state the tool itself owns (filters,
 *    follow, pane order, …): snapshot the item id, read saved state once,
 *    mirror collect() reactively, save at dumps + destroy.
 * 2. SELF-PERSISTING BASE COMPONENTS — ToolHost provides the pane's item id
 *    via the host context (`useHost`), so shared primitives (VirtualTree's scroller,
 *    accordion rows) persist their own micro-state under (itemId, subkey)
 *    without any per-tool wiring: `usePaneScrollPersist`, `usePaneRowToggle`.
 *
 * Runes module (.svelte.ts); every helper must be called during component init
 */
import { onDestroy, getContext, setContext } from 'svelte';
import { getViewState, setViewState, registerViewStateFlush, type ViewState } from './tool-state';
import type { Tool } from './tool-contract';

// ── host identity (context) ────────────────────────────────────────────────

const HOST_CTX: string = 'tool-host';

/**
 * who hosts a tool subtree: ToolHost provides one per mount, fixed for that mount's life (a
 * change of tool or pane item remounts the subtree under a new host)
 */
export interface ToolHostCtx {
  /** the hosted tool: its id names the view (hover gates, zen urls) */
  tool: Tool;
  /** the pane item the subtree persists under; null with no pane (zen) */
  paneId: string | null;
  /** hosted fullscreen in zen mode */
  zen: boolean;
}

/** provide `host` to the subtree; only `ToolHost` calls this, at the init of each mount */
export function provideHost(host: ToolHostCtx): void {
  setContext(HOST_CTX, host);
}

/** the host of the caller's subtree (null outside any ToolHost) */
export function useHost(): ToolHostCtx | null {
  return getContext<ToolHostCtx | undefined>(HOST_CTX) ?? null;
}

/**
 * the pane item id of the caller's host (null outside a pane, e.g. zen mode:
 * helpers then degrade to non-persisting no-ops, so components stay usable
 * anywhere)
 */
export function usePaneId(): string | null {
  return useHost()?.paneId ?? null;
}

export interface PersistedViewState {
  /**
   * the pane item id SNAPSHOT from the `usePersistedViewState` call: by destroy-save time the
   * live `activeItemId` prop reads as the NEXT item (or null), which would misfile the state
   */
  itemId: string;
  /** state as restored at mount — seed component $state from this */
  saved: ViewState;
  /** push `collect()` to the registry now (also runs at dumps + destroy) */
  save: () => void;
}

export function usePersistedViewState(
  activeItemId: string,
  collect: () => ViewState,
): PersistedViewState {
  const itemId: string = activeItemId;
  const saved: ViewState = getViewState(itemId);
  const save = (): void => setViewState(itemId, collect());
  const unregisterFlush: () => void = registerViewStateFlush(save);
  // reactive mirror: collapse/filter/toggle changes never call setViewState
  // themselves — if state only reached the registry when a dump's flush PULLED
  // it, nothing would ever request the dump that persists it. Reading collect()
  // in an effect subscribes to the tool's reactive state, so every change
  // lands in the registry (which schedules the debounced dump). Non-reactive
  // reads in collect() (an element's scrollTop) still ride along at flush time.
  $effect(() => {
    save();
  });
  onDestroy((): void => {
    unregisterFlush();
    save();
  });
  return { itemId, saved, save };
}

// ── self-persisting scroll (base components + plain panes) ─────────────────

export interface PaneScroll {
  /**
   * the position restored at init — 0 when none (lets VirtualTree arbitrate
   * restore-vs-reveal: a restored position holds until the user navigates)
   */
  savedScrollTop: number;
}

/**
 * scroll persistence for a pane's scroller — restore + tracking + teardown-safe
 * saves, self-contained (pane id via context; registry subkey `scrollTop`).
 * Each concern has a trap:
 *
 * - RESTORE: virtualized trees mount their scroller ASYNC (after the tree
 *   builds), so an onMount read misses it — apply when the element binds, and
 *   RE-apply on every rebind (an `{#if}` cycle hands back a fresh el at 0).
 *   The rAF write lets content render before scrolling it.
 * - TRACKING: a scroll listener keeps a SHADOW current and debounces the
 *   registry write (scroll touches no reactive state, so nothing else sees it).
 * - TEARDOWN: Svelte nulls `bind:` refs BEFORE onDestroy — an el read at
 *   destroy-time gave 0 and clobbered the real position on every tab switch.
 *   The destroy write uses the shadow, which SEEDS from the saved value so a
 *   boot-instance dying before its content loads can't zero it either
 */
/** frames to keep re-applying a restore while async content grows tall enough */
const SCROLL_RESTORE_FRAMES: number = 30;

export function usePaneScrollPersist(getScrollEl: () => HTMLElement | undefined): PaneScroll {
  const itemId: string | null = usePaneId();
  const savedScrollTop: number = itemId ? ((getViewState(itemId).scrollTop as number) ?? 0) : 0;
  let shadow: number = savedScrollTop;
  let writeTimer: ReturnType<typeof setTimeout> | null = null;
  // suppress the scroll listener while WE drive scrollTop during a restore — a
  // short container clamps our write, and that clamped scroll event would
  // otherwise overwrite the shadow with the wrong (small) value.
  let restoring: boolean = false;
  // user-intent gate: ONLY persist a scroll the user actually drove. Programmatic
  // scrolls must not clobber the saved position — a follow-reveal fired on navigation
  // (esp. with the sidebar UNFOCUSED, where the file tree follows the active file) and
  // a rebuild clamping scrollTop to 0 both fire scroll events with no user gesture.
  // That was the "file tree loses its scroll position" bug: the knowtree rarely reveals
  // on nav, so it didn't hit it. A recent wheel/key, or an in-progress pointer drag
  // (scrollbar/touch), marks intent.
  let lastGestureAt: number = 0;
  let pointerDown: boolean = false;
  const GESTURE_WINDOW_MS: number = 700;
  const markGesture = (): void => { lastGestureAt = Date.now(); };
  const onPointerDown = (): void => { pointerDown = true; };
  const onPointerUp = (): void => { pointerDown = false; };
  const userDriven = (): boolean => pointerDown || (Date.now() - lastGestureAt <= GESTURE_WINDOW_MS);

  const write = (): void => { if (itemId) { setViewState(itemId, { scrollTop: shadow }); } };
  const onScroll = (event: Event): void => {
    if (restoring || !userDriven()) { return; }
    shadow = (event.currentTarget as HTMLElement).scrollTop;
    if (writeTimer) { clearTimeout(writeTimer); }
    writeTimer = setTimeout(write, 300);
  };

  $effect(() => {
    const el: HTMLElement | undefined = getScrollEl();
    if (!el) { return; }
    el.addEventListener('scroll', onScroll);
    el.addEventListener('wheel', markGesture, { passive: true });
    el.addEventListener('keydown', markGesture);
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    // RESTORE: content fills over MANY frames (virtualized lists, derived scans),
    // so a single-frame write clamps against a still-short container and the
    // position is lost. Re-apply until it sticks (el reaches target) or the
    // frame budget runs out (content genuinely shorter now — e.g. fewer refs).
    if (shadow > 0) {
      const target: number = shadow;
      restoring = true;
      let frames: number = 0;
      const apply = (): void => {
        el.scrollTop = target;
        if (el.scrollTop >= target || frames++ >= SCROLL_RESTORE_FRAMES) {
          restoring = false;   // settled (or gave up) — resume tracking user scrolls
          return;
        }
        requestAnimationFrame(apply);
      };
      requestAnimationFrame(apply);
    }
    return (): void => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', markGesture);
      el.removeEventListener('keydown', markGesture);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
    };
  });

  onDestroy((): void => {
    if (writeTimer) { clearTimeout(writeTimer); }
    write();
  });

  return { savedScrollTop };
}

// ── self-persisting opaque blob (imperative libs) ──────────────────────────

export interface PaneBlob<T> {
  /** the blob restored at init (undefined when none / outside a pane) */
  saved: T | undefined;
}

/**
 * persist an opaque, imperatively-owned view-state blob under the pane
 * (registry subkey). For libs (treehouze) whose state isn't reactive Svelte
 * state we can mirror — `capture()` is called ONLY at flush (autosave/quit) and
 * destroy to snapshot the CURRENT state, never per reactive change. The caller
 * restores `saved` however the lib wants (e.g. treehouze's loadState before its
 * first draw). Outside a pane (zen mode → no pane context) → saved undefined,
 * writes no-op
 */
export function usePaneBlob<T>(subkey: string, capture: () => T | undefined): PaneBlob<T> {
  const itemId: string | null = usePaneId();
  const saved: T | undefined = itemId ? (getViewState(itemId)[subkey] as T | undefined) : undefined;
  const write = (): void => {
    if (!itemId) { return; }
    const blob: T | undefined = capture();
    if (blob !== undefined) { setViewState(itemId, { [subkey]: blob }); }
  };
  const unregisterFlush: () => void = registerViewStateFlush(write);
  onDestroy((): void => {
    unregisterFlush();
    write();
  });
  return { saved };
}

// ── self-persisting accordion rows ─────────────────────────────────────────

export interface RowToggle {
  initial: boolean;
  set: (expanded: boolean) => void;
}

/**
 * per-row expand/collapse persistence for accordion primitives (ContextItem
 * & co). Rows are virtualized AND rebuilt whenever their derives recompute —
 * component-local expand state dies on every rebuild, which is why "collapse
 * state doesn't save" kept coming back. Each row persists its own bit under
 * the pane's `expandedRows` set, keyed by a caller-stable `persistKey`
 * (`<paneId>:<target>`); a remounted row re-reads it. No persistKey (or no
 * pane, e.g. zen mode) → null, row stays purely local. Query-scoped panes
 * (Search) DO persist, but merge-clear `expandedRows` + `scrollTop` on query
 * change — saved rows only ever restore under the query they belong to
 */
export function usePaneRowToggle(persistKey: string | undefined): RowToggle | null {
  if (!persistKey) { return null; }
  const itemId: string | null = usePaneId();
  if (!itemId) { return null; }
  const rows: string[] = (getViewState(itemId).expandedRows as string[]) ?? [];
  return {
    initial: rows.includes(persistKey),
    set: (expanded: boolean): void => {
      const saved: string[] = (getViewState(itemId).expandedRows as string[]) ?? [];
      const next: string[] = expanded ? [...saved, persistKey] : saved.filter((row: string): boolean => row !== persistKey);
      // each row once, at its first position
      const once: string[] = next.filter((row: string, i: number): boolean => next.indexOf(row) === i);
      setViewState(itemId, { expandedRows: once });
    },
  };
}
