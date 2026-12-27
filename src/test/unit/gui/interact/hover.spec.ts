/**
 * hover service — timing + state-machine coverage beyond the per-view gating
 * spec (src/test/unit/gui/hover.spec.ts): the show/hide debounce dance, the
 * card keep-alive handshake, target resolution (live/zombie/missing content),
 * and the failure tier (a caudex that throws mid-debounce)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import { createHoverService, type HoverCaudex, type HoverDeps } from '$lib/gui/interact/hover';

/** mirror hover.ts's debounce constants (not exported) */
const SHOW_DELAY = 300;
const HIDE_DELAY = 250;

function liveCaudex(contents: Record<string, string> = { 'uri:foo': '# Foo' }): HoverCaudex {
  return {
    describeRef: (f: string) => ({
      name: f, state: 'live' as const, type: undefined, uri: `uri:${f}`, title: null, creatable: false,
    }),
    fileContents: (): Record<string, string> => contents,
  };
}

/** default settings and no registered tools: every gate stays open */
function ungated(caudex: HoverCaudex, settings: Writable<Settings> = writable({} as Settings)): HoverDeps {
  return { caudex, settings, tool: (): undefined => undefined };
}

function zombieCaudex(): HoverCaudex {
  return {
    describeRef: (f: string) => ({
      name: f, state: 'zombie' as const, type: undefined, uri: null, title: null, creatable: true,
    }),
    fileContents: (): Record<string, string> => ({}),
  };
}

describe('hover service — show/hide timing', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('show() debounces, then publishes position + resolution + content', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 11, 22, 'Editor');
    expect(get(hover).visible).toBe(false);                 // still debouncing
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover)).toEqual({ visible: true, filename: 'foo', x: 11, y: 22, nodeState: 'live', content: '# Foo', header: null });
  });

  it('publishes the #header fragment when a header-level hover supplies one', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 11, 22, 'Editor', 'Section');
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover).header).toBe('Section');
  });

  it('hide() keeps the card up through the grace period, then hides', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    hover.hide();
    expect(get(hover).visible).toBe(true);                  // grace period — cursor traveling to the card
    vi.advanceTimersByTime(HIDE_DELAY);
    expect(get(hover).visible).toBe(false);
  });

  it('hiding only flips visibility — the last target stays in state', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 3, 4);
    vi.advanceTimersByTime(SHOW_DELAY);
    hover.hide();
    vi.advanceTimersByTime(HIDE_DELAY);
    expect(get(hover).filename).toBe('foo');                // retained, just invisible
    expect(get(hover).content).toBe('# Foo');
  });

  it('re-show cancels a pending hide (hover back onto the link = no flicker)', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    hover.hide();
    hover.show('foo', 0, 0);                                // back on the link before HIDE_DELAY
    vi.advanceTimersByTime(HIDE_DELAY);                     // stale hide must NOT fire
    expect(get(hover).visible).toBe(true);
  });

  it('retargeting mid-debounce shows only the LAST target', () => {
    const resolved: string[] = [];
    const caudex: HoverCaudex = {
      describeRef: (f: string) => {
        resolved.push(f);
        return { name: f, state: 'live' as const, type: undefined, uri: `uri:${f}`, title: null, creatable: false };
      },
      fileContents: (): Record<string, string> => ({}),
    };
    const hover = createHoverService(ungated(caudex));
    hover.show('first', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY / 2);
    hover.show('second', 0, 0);                             // sweep onto another link
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(resolved).toEqual(['second']);                   // first never even resolved
    expect(get(hover).filename).toBe('second');
  });

  it('an empty filename never shows', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover).visible).toBe(false);
  });

});

describe('hover service — card keep-alive handshake', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keepAlive() (cursor on the card) cancels a pending hide; releaseAlive() resumes it', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    hover.hide();
    hover.keepAlive();                                      // cursor reached the card
    vi.advanceTimersByTime(HIDE_DELAY * 2);
    expect(get(hover).visible).toBe(true);                  // held alive
    hover.releaseAlive();                                   // cursor left the card
    vi.advanceTimersByTime(HIDE_DELAY);
    expect(get(hover).visible).toBe(false);
  });

  it('a hide() racing in while the cursor is ON the card does not retract it', () => {
    const hover = createHoverService(ungated(liveCaudex()));
    hover.show('foo', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    hover.keepAlive();                                      // on the card first
    hover.hide();                                           // a late link-mouseleave arrives
    vi.advanceTimersByTime(HIDE_DELAY);
    expect(get(hover).visible).toBe(true);                  // onCard guard holds
  });

});

describe('hover service — target resolution', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a zombie target shows with no content (uri-less, creatable)', () => {
    const hover = createHoverService(ungated(zombieCaudex()));
    hover.show('zombie', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover).visible).toBe(true);
    expect(get(hover).nodeState).toBe('zombie');
    expect(get(hover).content).toBe('');
  });

  it('a live target missing from fileContents falls back to empty content', () => {
    // the `?? ''` fallback: a resolved uri absent from the contents map renders
    // exactly like an EMPTY file — the two cases are indistinguishable downstream.
    const hover = createHoverService(ungated(liveCaudex({ /* no entries */ })));
    hover.show('foo', 0, 0);
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover).nodeState).toBe('live');
    expect(get(hover).content).toBe('');
  });

  it.todo('distinguish "content missing from the index" from a legitimately empty file (fail-fast rules: an unreadable doc is not an empty doc)');

  it('the master turned off mid-debounce clears the pending show and resets state', () => {
    const settings: Writable<Settings> = writable({} as Settings);
    const hover = createHoverService(ungated(liveCaudex(), settings));
    const stop = hover.subscribe((): void => {});   // the host reads the state
    hover.show('foo', 5, 5);
    settings.set({ wikilinks: { hoverPreview: false } } as Settings);
    vi.advanceTimersByTime(SHOW_DELAY);
    expect(get(hover)).toEqual({ visible: false, filename: '', x: 0, y: 0, nodeState: 'void', content: '', header: null });
    stop();
  });

});

describe('hover service — failure tier (caudex able to fail)', () => {

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a throwing describeRef propagates out of the debounce tick (not swallowed)', () => {
    const caudex: HoverCaudex = {
      describeRef: () => { throw new Error('index corrupt'); },
      fileContents: (): Record<string, string> => ({}),
    };
    const hover = createHoverService(ungated(caudex));
    hover.show('foo', 0, 0);
    expect(() => vi.advanceTimersByTime(SHOW_DELAY)).toThrow('index corrupt');
    expect(get(hover).visible).toBe(false);                 // nothing half-shown
  });

  it('a throwing fileContents propagates too', () => {
    const caudex: HoverCaudex = {
      describeRef: (f: string) => ({
        name: f, state: 'live' as const, type: undefined, uri: `uri:${f}`, title: null, creatable: false,
      }),
      fileContents: (): Record<string, string> => { throw new Error('contents unavailable'); },
    };
    const hover = createHoverService(ungated(caudex));
    hover.show('foo', 0, 0);
    expect(() => vi.advanceTimersByTime(SHOW_DELAY)).toThrow('contents unavailable');
  });

});
