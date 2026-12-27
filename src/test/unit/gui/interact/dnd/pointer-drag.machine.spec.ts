/**
 * the pointer-drag MACHINE — armPress lifecycle, zone registry + routing,
 * preview, click suppression, and edge auto-scroll. Complements
 * pointer-drag.spec.ts, which covers the pure geometry helpers.
 *
 * jsdom has no PointerEvent and no layout, so:
 *   - the arming event is a stub object (armPress only reads its fields),
 *   - move/up/cancel are MouseEvents dispatched under pointer* type names,
 *   - document.elementFromPoint is stubbed per test (real zone elements in the
 *     DOM keep closest()/getAttribute real) and restored in afterEach
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';
import { createDragDropIndicator } from '$lib/gui/state';
import type { DragDropIndicator } from '$lib/gui/state';
import {
  armPress, armTabPress, registerDragZone, consumeClickSuppression,
  edgeAutoScroll, stopAllEdgeScroll,
  type ArmOptions, type DragTab, type DragZoneHandlers,
} from '$lib/gui/interact/dnd/pointer-drag';

const realElementFromPoint = document.elementFromPoint;

let source: HTMLElement;
let dragDropIndicator: Writable<DragDropIndicator>;
let unregisters: Array<() => void> = [];

function press(overrides: Record<string, unknown> = {}): PointerEvent {
  return {
    button: 0, metaKey: false, ctrlKey: false, shiftKey: false,
    pointerId: 1, clientX: 0, clientY: 0,
    target: source, currentTarget: source,
    ...overrides,
  } as unknown as PointerEvent;
}

/**
 * listeners are registered under pointer* names; jsdom dispatch only needs the
 * type string to match, and MouseEvent carries the clientX/Y the machine reads
 */
function fire(type: 'pointermove' | 'pointerup' | 'pointercancel', x: number = 0, y: number = 0): void {
  source.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
}

function makeZone(id: string, kinds?: string[]): { el: HTMLElement; handlers: { kinds?: string[]; over: ReturnType<typeof vi.fn>; drop: ReturnType<typeof vi.fn>; leave: ReturnType<typeof vi.fn> } } {
  const el: HTMLElement = document.createElement('div');
  el.setAttribute('data-drag-zone', id);
  document.body.appendChild(el);
  const handlers = { kinds, over: vi.fn(), drop: vi.fn(), leave: vi.fn() };
  unregisters.push(registerDragZone(id, handlers as DragZoneHandlers));
  return { el, handlers };
}

/** point the machine's hit-testing at `el` (null = empty space) */
function aimAt(el: Element | null): void {
  document.elementFromPoint = vi.fn((): Element | null => el) as typeof document.elementFromPoint;
}

// the arm options with onEnd as a spy, so a spec can read its calls
interface SpiedArmOptions extends ArmOptions {
  onEnd: Mock<() => void>;
}

function opts(overrides: Partial<SpiedArmOptions> = {}): SpiedArmOptions {
  return { getPayload: (): DragTab[] => [{ itemId: 'a', nodeId: 'n1' }], label: 'A', indicator: dragDropIndicator, onEnd: vi.fn<() => void>(), ...overrides };
}

beforeEach(() => {
  source = document.createElement('div');
  (source as unknown as Record<string, unknown>).setPointerCapture = vi.fn();
  (source as unknown as Record<string, unknown>).releasePointerCapture = vi.fn();
  document.body.appendChild(source);
  aimAt(null);
  dragDropIndicator = createDragDropIndicator();
});

afterEach(() => {
  // Escape tears down any still-armed press (the machine's own cleanup path)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  consumeClickSuppression();
  stopAllEdgeScroll();
  for (const un of unregisters) un();
  unregisters = [];
  document.elementFromPoint = realElementFromPoint;
  document.body.innerHTML = '';
  document.body.classList.remove('tab-pointer-dragging');
  vi.unstubAllGlobals();
});

describe('pointer-drag machine: arming guards', () => {

  it('non-primary buttons and modifier-held presses never arm', () => {
    armPress(press({ button: 2 }), opts());
    armPress(press({ metaKey: true }), opts());
    armPress(press({ ctrlKey: true }), opts());
    armPress(press({ shiftKey: true }), opts());
    expect(source.setPointerCapture).not.toHaveBeenCalled();
  });

  it('presses on an ignoreSelector match (e.g. a close button) never arm', () => {
    const btn: HTMLElement = document.createElement('button');
    btn.className = 'rm-tab-btn';
    source.appendChild(btn);
    armPress(press({ target: btn }), opts({ ignoreSelector: '.rm-tab-btn' }));
    expect(source.setPointerCapture).not.toHaveBeenCalled();
  });

});

describe('pointer-drag machine: click vs drag threshold', () => {

  it('a plain press+release stays a click: no preview, no suppression, no onEnd', () => {
    const o = opts();
    armPress(press(), o);
    expect(source.setPointerCapture).toHaveBeenCalledWith(1);
    fire('pointerup');
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
    expect(consumeClickSuppression()).toBe(false);
    expect(get(dragDropIndicator).visible).toBe(false);
    expect(o.onEnd).not.toHaveBeenCalled();
  });

  it('jitter below the threshold stays a click', () => {
    const o = opts();
    armPress(press(), o);
    fire('pointermove', 2, 2);   // hypot ≈ 2.8 < 4
    fire('pointerup', 2, 2);
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
    expect(consumeClickSuppression()).toBe(false);
    expect(o.onEnd).not.toHaveBeenCalled();
  });

  it('crossing the threshold begins the drag: payload seeded, preview floated, body flagged', () => {
    armPress(press(), opts({ label: 'my tab' }));
    fire('pointermove', 10, 0);
    // payload seeded; the indicator's VISIBILITY then belongs to zone routing —
    // this move is over empty space, so it is already hidden again
    expect(get(dragDropIndicator).draggedData).toEqual([{ itemId: 'a', nodeId: 'n1' }]);
    expect(get(dragDropIndicator).visible).toBe(false);
    const preview = document.querySelector('.tab-drag-preview') as HTMLElement;
    expect(preview).not.toBeNull();
    expect(preview.textContent).toBe('my tab');
    expect(document.body.classList.contains('tab-pointer-dragging')).toBe(true);
    fire('pointerup', 10, 0);
  });

  it('a multi-tab payload shows a count on the preview', () => {
    armPress(press(), opts({
      label: 'A',
      getPayload: (): DragTab[] => [{ itemId: 'a', nodeId: 'n1' }, { itemId: 'b', nodeId: 'n1' }],
    }));
    fire('pointermove', 10, 0);
    expect((document.querySelector('.tab-drag-preview') as HTMLElement).textContent).toBe('A  +1');
    fire('pointerup', 10, 0);
  });

});

describe('pointer-drag machine: zone routing', () => {

  it('moving over a registered zone calls over(x, y); leaving it calls leave() and hides the indicator', () => {
    const z = makeZone('z1');
    armPress(press(), opts());
    aimAt(z.el);
    fire('pointermove', 10, 5);
    expect(z.handlers.over).toHaveBeenCalledWith(10, 5);
    aimAt(document.body);        // body has no zone ancestor → empty space
    fire('pointermove', 50, 5);
    expect(z.handlers.leave).toHaveBeenCalledTimes(1);
    expect(get(dragDropIndicator).visible).toBe(false);
    fire('pointerup', 50, 5);
  });

  it('dropping over a zone executes its drop and arms click suppression', () => {
    const z = makeZone('z1');
    const o = opts();
    armPress(press(), o);
    aimAt(z.el);
    fire('pointermove', 10, 5);
    fire('pointerup', 12, 6);
    expect(z.handlers.drop).toHaveBeenCalledWith(12, 6);
    expect(consumeClickSuppression()).toBe(true);
    expect(consumeClickSuppression()).toBe(false);   // consumed exactly once
    expect(o.onEnd).toHaveBeenCalledTimes(1);
    // full teardown: preview + body flag gone, capture released
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
    expect(document.body.classList.contains('tab-pointer-dragging')).toBe(false);
    expect(source.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it('dropping over empty space cancels: indicator reset, payload cleared', () => {
    const o = opts();
    armPress(press(), o);
    fire('pointermove', 10, 0);
    expect(get(dragDropIndicator).draggedData).toHaveLength(1);
    fire('pointerup', 10, 0);    // aimAt(null) from setup
    expect(get(dragDropIndicator).visible).toBe(false);
    expect(get(dragDropIndicator).draggedData).toEqual([]);
    expect(consumeClickSuppression()).toBe(true);
    expect(o.onEnd).toHaveBeenCalledTimes(1);
  });

  it('an inner zone that rejects the payload kind walks out to its accepting ancestor', () => {
    const outer = makeZone('outer');                     // default kind: multiplex items
    const inner = makeZone('inner', ['knowtree-node']);   // rejects the default kind
    outer.el.appendChild(inner.el);
    armPress(press(), opts());
    aimAt(inner.el);
    fire('pointermove', 10, 5);
    expect(inner.handlers.over).not.toHaveBeenCalled();
    expect(outer.handlers.over).toHaveBeenCalledWith(10, 5);
    fire('pointerup', 10, 5);
    expect(outer.handlers.drop).toHaveBeenCalled();
  });

  it('a declared kind routes only to zones accepting it', () => {
    const tabZone = makeZone('tabs');                    // default kind only
    armPress(press(), opts({ kind: 'knowtree-node' }));
    aimAt(tabZone.el);
    fire('pointermove', 10, 5);
    expect(tabZone.handlers.over).not.toHaveBeenCalled();
    expect(get(dragDropIndicator).visible).toBe(false);  // treated as empty space
    fire('pointerup', 10, 5);
    expect(tabZone.handlers.drop).not.toHaveBeenCalled();
  });

  it('an unregistered zone element is empty space', () => {
    const z = makeZone('gone');
    unregisters.shift()!();                              // unmounted
    armPress(press(), opts());
    aimAt(z.el);
    fire('pointermove', 10, 5);
    fire('pointerup', 10, 5);
    expect(z.handlers.drop).not.toHaveBeenCalled();
    expect(get(dragDropIndicator).visible).toBe(false);  // cancelled like a miss
  });

  it('a stale unregister (after remount re-registered) does not evict the live handlers', () => {
    const el: HTMLElement = document.createElement('div');
    el.setAttribute('data-drag-zone', 'dup');
    document.body.appendChild(el);
    const stale: DragZoneHandlers = { over: vi.fn(), drop: vi.fn() };
    const live = { over: vi.fn(), drop: vi.fn() };
    const unregStale = registerDragZone('dup', stale);
    unregisters.push(registerDragZone('dup', live as DragZoneHandlers));   // remount overwrote
    unregStale();                                        // old instance unmounts late
    armPress(press(), opts());
    aimAt(el);
    fire('pointermove', 10, 5);
    expect(live.over).toHaveBeenCalled();                // still routed
    fire('pointerup', 10, 5);
  });

});

describe('pointer-drag machine: cancellation', () => {

  it('Escape mid-drag cancels: teardown + indicator reset + onEnd + suppression', () => {
    const o = opts();
    armPress(press(), o);
    fire('pointermove', 10, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
    expect(get(dragDropIndicator).visible).toBe(false);
    expect(o.onEnd).toHaveBeenCalledTimes(1);
    expect(consumeClickSuppression()).toBe(true);
  });

  it('pointercancel mid-drag cancels the same way', () => {
    const o = opts();
    armPress(press(), o);
    fire('pointermove', 10, 0);
    fire('pointercancel');
    expect(get(dragDropIndicator).visible).toBe(false);
    expect(o.onEnd).toHaveBeenCalledTimes(1);
    expect(consumeClickSuppression()).toBe(true);
  });

  it('Escape BEFORE the threshold just disarms: no onEnd, no suppression, dead listeners', () => {
    const o = opts();
    armPress(press(), o);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(o.onEnd).not.toHaveBeenCalled();
    expect(consumeClickSuppression()).toBe(false);
    fire('pointermove', 100, 0);                         // listeners removed — no late drag
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
  });

  it('non-Escape keys do not disturb the drag', () => {
    armPress(press(), opts());
    fire('pointermove', 10, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(document.querySelector('.tab-drag-preview')).not.toBeNull();
    fire('pointerup', 10, 0);
  });

});

describe('pointer-drag machine: click suppression expiry', () => {

  it('unconsumed suppression auto-expires after the task, never leaking onto the next click', () => {
    vi.useFakeTimers();
    try {
      armPress(press(), opts());
      fire('pointermove', 10, 0);
      fire('pointerup', 10, 0);
      vi.advanceTimersByTime(0);                         // the click that never consulted the flag
      expect(consumeClickSuppression()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

});

describe('pointer-drag machine: armTabPress', () => {

  it('a pressed tab inside the current multi-selection drags the whole selection', () => {
    const sel: DragTab[] = [{ itemId: 'a', nodeId: 'n1' }, { itemId: 'b', nodeId: 'n1' }];
    dragDropIndicator.update((s) => ({ ...s, draggedData: sel }));
    armTabPress(press(), { itemId: 'b', nodeId: 'n1' }, 'B', dragDropIndicator);
    fire('pointermove', 10, 0);
    expect(get(dragDropIndicator).draggedData).toEqual(sel);
    fire('pointerup', 10, 0);
  });

  it('a pressed tab outside the selection drags alone', () => {
    dragDropIndicator.update((s) => ({ ...s, draggedData: [{ itemId: 'a', nodeId: 'n1' }] }));
    armTabPress(press(), { itemId: 'c', nodeId: 'n2' }, 'C', dragDropIndicator);
    fire('pointermove', 10, 0);
    expect(get(dragDropIndicator).draggedData).toEqual([{ itemId: 'c', nodeId: 'n2' }]);
    fire('pointerup', 10, 0);
  });

  it('presses on the tab close button never arm', () => {
    const btn: HTMLElement = document.createElement('button');
    btn.className = 'rm-tab-btn';
    source.appendChild(btn);
    armTabPress(press({ target: btn }), { itemId: 'a', nodeId: 'n1' }, 'A', dragDropIndicator);
    expect(source.setPointerCapture).not.toHaveBeenCalled();
  });

});

describe('pointer-drag machine: failure tier', () => {

  it('a throwing releasePointerCapture (capture already gone) does not break teardown', () => {
    // the one commented suppress in the machine: expected + recoverable
    (source.releasePointerCapture as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('no capture');
    });
    const z = makeZone('z1');
    armPress(press(), opts());
    aimAt(z.el);
    fire('pointermove', 10, 5);
    fire('pointerup', 10, 5);
    expect(z.handlers.drop).toHaveBeenCalled();          // the drop still executed
    expect(document.querySelector('.tab-drag-preview')).toBeNull();
    expect(document.body.classList.contains('tab-pointer-dragging')).toBe(false);
  });

});

describe('pointer-drag machine: edge auto-scroll', () => {

  let rafCbs: FrameRequestCallback[];
  let cancelSpy: ReturnType<typeof vi.fn>;
  let container: HTMLElement;

  beforeEach(() => {
    rafCbs = [];
    cancelSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { rafCbs.push(cb); return rafCbs.length; });
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);
    container = document.createElement('div');
    container.getBoundingClientRect = vi.fn((): DOMRect => ({ left: 0, right: 200, top: 0, bottom: 30, width: 200, height: 30, x: 0, y: 0, toJSON: () => ({}) } as DOMRect));
    container.scrollLeft = 50;
  });

  it('a pointer in the left edge zone scrolls left each frame', () => {
    edgeAutoScroll(container, 10);                       // < left + 44
    expect(rafCbs).toHaveLength(1);
    rafCbs.shift()!(0);
    expect(container.scrollLeft).toBe(40);
    expect(rafCbs).toHaveLength(1);                      // loop re-armed
  });

  it('a pointer in the right edge zone scrolls right', () => {
    edgeAutoScroll(container, 190);                      // > right - 44
    rafCbs.shift()!(0);
    expect(container.scrollLeft).toBe(60);
  });

  it('moving back to the middle stops the loop on its next frame', () => {
    edgeAutoScroll(container, 10);
    rafCbs.shift()!(0);                                  // one left step
    edgeAutoScroll(container, 100);                      // middle → dir 0 (no second loop)
    expect(rafCbs).toHaveLength(1);
    rafCbs.shift()!(0);                                  // loop sees dir 0 and exits
    expect(container.scrollLeft).toBe(40);               // no further scrolling
    expect(rafCbs).toHaveLength(0);                      // not re-armed
  });

  it('stopAllEdgeScroll cancels in-flight loops', () => {
    edgeAutoScroll(container, 10);
    stopAllEdgeScroll();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    // a fresh edge press can start a new loop afterward
    edgeAutoScroll(container, 10);
    expect(rafCbs).toHaveLength(2);                      // old (cancelled) + new
  });

});
