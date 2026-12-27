/**
 * scroll + caret persistence — unit tests for the subsystem behind
 * CodeMirrorEditor.svelte. Locks the pure decisions (saved-head validity, restore
 * target) and the factory's save/onScroll behavior incl. the detached-DOM shadow
 * fallbacks that keep a returning tab from reopening at the top
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { EditorView } from '@codemirror/view';
import {
  createCmScrollState,
  resolveSavedHead,
  restoreTargetTop,
  type CmScrollState,
  type ScrollStateSaved,
} from '$lib/gui/tools/editor/codemirror/cm-scroll-state';

function stubView(o: { scrollTop?: number; scrollHeight?: number; clientHeight?: number; head?: number } = {}): EditorView {
  return {
    scrollDOM: { scrollTop: o.scrollTop ?? 0, scrollHeight: o.scrollHeight ?? 0, clientHeight: o.clientHeight ?? 0 },
    state: { selection: { main: { head: o.head ?? 0 } } },
    requestMeasure: vi.fn(),
  } as unknown as EditorView;
}

describe('resolveSavedHead', () => {

  it('returns the saved head when it is a valid offset', () => {
    expect(resolveSavedHead({ selHead: 50 }, 100)).toBe(50);
  });

  it('undefined when the head runs past the content length', () => {
    expect(resolveSavedHead({ selHead: 200 }, 100)).toBeUndefined();
  });

  it('undefined when there is no numeric head', () => {
    expect(resolveSavedHead({}, 100)).toBeUndefined();
    expect(resolveSavedHead(null, 100)).toBeUndefined();
  });

});

describe('restoreTargetTop', () => {

  it('is the fraction of the scrollable height', () => {
    expect(restoreTargetTop(0.5, 1000, 400)).toBe(300);
    expect(restoreTargetTop(0, 1000, 400)).toBe(0);
  });

});

describe('createCmScrollState', () => {

  let view: EditorView | null;
  let store: Record<string, ScrollStateSaved>;
  let scroll: CmScrollState;
  const KEY = 'file:note';

  function build(getKey: () => string | null = () => KEY): void {
    store = {};
    scroll = createCmScrollState({
      getView: () => view,
      getKey,
      getSaved: (k) => store[k] ?? {},
      setSaved: (k, partial) => { store[k] = { ...store[k], ...partial }; },
    });
  }

  beforeEach(() => { view = stubView(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('save() persists scrollTop, fraction, and caret head', () => {
    view = stubView({ scrollTop: 120, scrollHeight: 1000, clientHeight: 400, head: 50 });
    build();
    scroll.save();
    expect(store[KEY]).toEqual({ scrollTop: 120, scrollFraction: 120 / 600, selHead: 50 });
  });

  it('save() no-ops without a view or a key', () => {
    build();
    view = null;
    scroll.save();
    view = stubView({ scrollTop: 10 });
    build(() => null);           // no current file → no key
    scroll.save();
    expect(store[KEY]).toBeUndefined();
  });

  it('save() falls back to shadowed live values when the DOM is detached', () => {
    // an attached scroll records the shadows...
    view = stubView({ scrollTop: 300, scrollHeight: 1000, clientHeight: 400 });
    build();
    scroll.onScroll();
    // ...then a destroy-time save fires against a detached (0-height) DOM
    view = stubView({ scrollTop: 0, scrollHeight: 0, clientHeight: 0, head: 0 });
    scroll.save();
    expect(store[KEY]).toEqual({ scrollTop: 300, scrollFraction: 0.5, selHead: 0 });
  });

  it('onScroll() schedules a debounced save', () => {
    view = stubView({ scrollTop: 80, scrollHeight: 1000, clientHeight: 400, head: 3 });
    build();
    scroll.onScroll();
    expect(store[KEY]).toBeUndefined();       // not yet — debounced
    vi.advanceTimersByTime(300);
    expect(store[KEY]?.scrollTop).toBe(80);
  });

  it('cancelPending() drops a scheduled save', () => {
    view = stubView({ scrollTop: 80, scrollHeight: 1000, clientHeight: 400 });
    build();
    scroll.onScroll();
    scroll.cancelPending();
    vi.advanceTimersByTime(300);
    expect(store[KEY]).toBeUndefined();
  });

  it('save() no-ops while a restore is in flight', () => {
    // stub requestMeasure so restore() sets the flag but never advances → stays restoring
    view = stubView({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
    build();
    store[KEY] = { scrollFraction: 0.5 };
    scroll.restore();
    expect(scroll.isRestoring()).toBe(true);
    store[KEY] = { scrollFraction: 0.5 };     // reset marker
    scroll.save();
    expect(store[KEY]).toEqual({ scrollFraction: 0.5 });  // untouched
  });

  it('resetShadows() clears the scrollTop shadow so it does not leak to a new file', () => {
    view = stubView({ scrollTop: 300, scrollHeight: 1000, clientHeight: 400 });
    build();
    scroll.onScroll();               // shadow = 300
    scroll.resetShadows();           // in-place file switch
    view = stubView({ scrollTop: 0, scrollHeight: 0, clientHeight: 0, head: 0 });  // detached
    scroll.save();
    expect(store[KEY]?.scrollTop).toBe(0);   // fell back to the RESET shadow, not 300
  });

  it('savedHead() resolves through the key + saved state', () => {
    view = stubView();
    build();
    store[KEY] = { selHead: 12 };
    expect(scroll.savedHead(100)).toBe(12);
    expect(scroll.savedHead(5)).toBeUndefined();   // head past content
  });

});
