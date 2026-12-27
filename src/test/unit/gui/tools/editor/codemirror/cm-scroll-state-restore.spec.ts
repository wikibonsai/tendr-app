/**
 * createCmScrollState — the restore() re-assert loop + its exit branches, which
 * cm-scroll-state.spec.ts leaves untested (it stubs requestMeasure dead). Here
 * requestMeasure runs its write synchronously and rAF is stubbed synchronous, so
 * the whole measure/re-assert cycle unwinds inside the restore() call. Locks:
 * convergence (3 stable cycles), the landing-shadow recording in done(), the
 * 20-cycle cap on a clamped DOM, and the view-vanishes-mid-flight bailouts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import type { EditorView } from '@codemirror/view';
import {
  createCmScrollState,
  type CmScrollState,
  type ScrollStateSaved,
} from '$lib/gui/tools/editor/codemirror/cm-scroll-state';

interface StubScrollDOM { scrollTop: number; scrollHeight: number; clientHeight: number }
interface StubView { scrollDOM: StubScrollDOM; state: { selection: { main: { head: number } } }; requestMeasure: (spec: { write: (m: unknown) => void }) => void }

/** a view whose requestMeasure runs the write phase SYNCHRONOUSLY */
function syncView(o: Partial<StubScrollDOM> & { head?: number } = {}): StubView {
  return {
    scrollDOM: { scrollTop: o.scrollTop ?? 0, scrollHeight: o.scrollHeight ?? 0, clientHeight: o.clientHeight ?? 0 },
    state: { selection: { main: { head: o.head ?? 0 } } },
    requestMeasure: (spec) => spec.write(null),
  };
}

describe('createCmScrollState — restore()', () => {

  let view: StubView | null;
  let store: Record<string, ScrollStateSaved>;
  let scroll: CmScrollState;
  let log: Mock<(...args: unknown[]) => void>;
  const KEY = 'file:note';

  function build(getView: () => StubView | null = () => view): void {
    store = {};
    log = vi.fn<(...args: unknown[]) => void>();
    scroll = createCmScrollState({
      getView: getView as () => EditorView | null,
      getKey: () => KEY,
      getSaved: (k) => store[k] ?? {},
      setSaved: (k, partial) => { store[k] = { ...store[k], ...partial }; },
      log,
    });
  }

  beforeEach(() => {
    // synchronous rAF so the re-assert loop unwinds inline (no CM involved here)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { cb(0); return 0; });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('re-asserts the saved fraction until stable, then clears the restoring flag', () => {
    view = syncView({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    expect(view.scrollDOM.scrollTop).toBe(300);          // 0.5 * (1000 - 400)
    expect(scroll.isRestoring()).toBe(false);            // loop completed
    expect(log.mock.calls.some((c) => c[0] === 'scroll restored')).toBe(true);
  });

  it('done() records the landing shadows — a detached save afterwards persists them', () => {
    view = syncView({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    // destroy-time save against a detached (0-height) DOM
    view = syncView({ scrollTop: 0, scrollHeight: 0, clientHeight: 0, head: 7 });
    scroll.save();
    expect(store[KEY]).toEqual({ scrollTop: 300, scrollFraction: 0.5, selHead: 7 });
    expect(log.mock.calls.some((c) => String(c[5] ?? '').includes('detached'))).toBe(true);
  });

  it('no-ops when there is nothing to restore (fraction 0 / missing)', () => {
    view = syncView({ scrollTop: 42, scrollHeight: 1000, clientHeight: 400 });
    build();
    scroll.restore();                       // no saved state at all
    expect(view.scrollDOM.scrollTop).toBe(42);
    store[KEY] = { scrollFraction: 0 };
    scroll.restore();
    expect(view.scrollDOM.scrollTop).toBe(42);
    expect(scroll.isRestoring()).toBe(false);
  });

  it('no-ops without a view', () => {
    view = null;
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    expect(scroll.isRestoring()).toBe(false);
  });

  it('gives up after the cycle cap when the DOM clamps every write (no infinite loop)', () => {
    view = syncView({ scrollHeight: 1000, clientHeight: 400 });
    let writes: number = 0;
    // a scroller that refuses to move — reads always 0, writes counted but dropped
    Object.defineProperty(view.scrollDOM, 'scrollTop', {
      get: (): number => 0,
      set: (_v: number): void => { writes++; },
    });
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();                       // unwinds synchronously
    expect(scroll.isRestoring()).toBe(false);
    expect(writes).toBeGreaterThan(20);     // re-asserted every cycle up to the cap
    expect(log.mock.calls.some((c) => c[0] === 'scroll restored')).toBe(true);
  });

  it('bails out when the view vanishes before the measure write runs', () => {
    const v = syncView({ scrollHeight: 1000, clientHeight: 400 });
    let captured: { write: (m: unknown) => void } | null = null;
    v.requestMeasure = (spec) => { captured = spec; };   // defer the write
    view = v;
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    expect(scroll.isRestoring()).toBe(true);
    view = null;                            // view destroyed before the measure fires
    captured!.write(null);
    expect(scroll.isRestoring()).toBe(false);
    expect(log).not.toHaveBeenCalled();     // silent bail, no 'scroll restored'
  });

  it('bails out when the view vanishes between apply and the next frame', () => {
    const v = syncView({ scrollHeight: 1000, clientHeight: 400 });
    let calls: number = 0;
    // present for restore() entry + the first apply, gone inside the rAF callback
    build((): StubView | null => (++calls <= 2 ? v : null));
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    expect(v.scrollDOM.scrollTop).toBe(300);             // first apply landed
    expect(scroll.isRestoring()).toBe(false);            // then the rAF bail cleared it
    expect(log.mock.calls.some((c) => c[0] === 'scroll restored')).toBe(false);
  });

  it('savedHead() is undefined when there is no current file key', () => {
    view = syncView();
    store = {};
    scroll = createCmScrollState({
      getView: () => view as unknown as EditorView,
      getKey: () => null,
      getSaved: (k) => store[k] ?? {},
      setSaved: (k, partial) => { store[k] = partial; },
    });
    expect(scroll.savedHead(100)).toBeUndefined();
  });

  it('honors a custom debounce window for scroll-driven saves', () => {
    vi.useFakeTimers();
    try {
      view = syncView({ scrollTop: 10, scrollHeight: 1000, clientHeight: 400 });
      store = {};
      scroll = createCmScrollState({
        getView: () => view as unknown as EditorView,
        getKey: () => KEY,
        getSaved: (k) => store[k] ?? {},
        setSaved: (k, partial) => { store[k] = { ...store[k], ...partial }; },
        debounceMs: 50,
      });
      scroll.onScroll();
      vi.advanceTimersByTime(49);
      expect(store[KEY]).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(store[KEY]?.scrollTop).toBe(10);
    } finally {
      vi.useRealTimers();
    }
  });

});
