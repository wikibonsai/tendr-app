/**
 * pointer-based drag-and-drop — the app-wide replacement for HTML5 dnd.
 *
 * This is a GUI-LEVEL SERVICE (like hotkeys): the multiplex (tabs, icon
 * strips, pane drops) and the tools (knowtree nodes, file-tree moves,
 * context-vault panes) all consume it as infrastructure below both layers —
 * it belongs to neither. Zone-specific drop POLICY stays with each consumer;
 * this module owns only the shared MECHANISM.
 *
 * WHY NOT HTML5 DND:
 *
 * The html5 dnd API is merely awkward everywhere, but on WebKit it is FRAGILE,
 * because WebKit implements it by bridging to a native OS drag session
 * (NSDraggingSession on macOS — and Tauri means WKWebView, so we live on
 * WebKit). That coupling hands the OS a VETO at drag initiation, and the veto
 * conditions are invisible to the page:
 *
 *   - DOM mutation in the mousedown→threshold window silently cancels
 *     initiation: a hover-tooltip timer firing, a drop-indicator insert, a
 *     smooth-scroll animation — each manifested as "tabs randomly can't be
 *     grabbed" with a different trigger.
 *   - css folklore gates initiation: `-webkit-user-select: none` containers
 *     need `-webkit-user-drag: element` on sources; a child marked
 *     `user-drag: none` blocks the press outright instead of delegating.
 *   - macOS FULLSCREEN parks a system accessory window (the menu-bar reveal
 *     strip) over the top of the screen; drag sessions originating beneath it
 *     never start — while every DOM-level probe (element state, hit tests,
 *     the mousemove stream) reads perfectly clean. Not fixable from the page,
 *     and not fixable by Tauri versions: it is the engine's native coupling.
 *
 * Pointer events never leave the page's event model: no native session
 * exists, so there is nothing for the engine or the OS to decline — on any
 * WebKit build, in fullscreen, forever. The price is owning the preview, the
 * movement threshold, cancellation, and click suppression — all deterministic
 * DOM programming, all observable via the debug-gated [dnd] traces.
 *
 * The trade-off accepted: pointer drags cannot cross the window boundary
 * (no OS interop). Tab reordering is strictly internal, so nothing is lost;
 * if tab TEAR-OUT to a new window is ever wanted, that one gesture will need
 * native assistance — do not resurrect html5 dnd wholesale for it.
 *
 * SHAPE: drag sources arm a press (`armTabPress` for tabs, `armPress`
 * directly for other surfaces like the sidebar icon strip). Past the movement
 * threshold the machine seeds the payload in the press's `indicator`
 * (multi-select aware via `decideDragPayload`), floats a preview, and routes
 * move/drop through the ZONE REGISTRY — pointer capture delivers all events
 * to the source element, so routing is manual `elementFromPoint` hit-testing
 * against `[data-drag-zone]` ancestors; `closest()` gives NESTED zones (the
 * icon strip inside a pane) natural precedence over their containers. Each zone
 * registers coordinate-based over/drop (+ optional leave) handlers on mount
 * (`registerDragZone`). The consumers own their indicator math and move/split
 * execution; this module is only the event source
 */
import { get } from 'svelte/store';
import type { Writable } from 'svelte/store';
import type { DragDropIndicator } from '$lib/gui/state';
import { log } from '$lib/system/logger';

export interface DragTab {
  itemId: string;
  nodeId: string;
}

export interface DragZoneHandlers {
  /**
   * payload kinds this zone accepts (default: multiplex items); routing skips a zone that
   * does not accept, so a knowtree-node drag never lights up a pane's tab-insert logic
   */
  kinds?: string[];
  /** pointer is over this zone at viewport (x, y) — position the indicator */
  over: (x: number, y: number) => void;
  /** pointer released over this zone at viewport (x, y) — execute the drop */
  drop: (x: number, y: number) => void;
  /** pointer left this zone mid-drag — clear any zone-local indicator */
  leave?: () => void;
}

export const DEFAULT_KIND: string = 'multiplex-items';

/** does a zone accept a payload kind? (default: multiplex items only) */
export function zoneAccepts(handlers: DragZoneHandlers, kind: string): boolean {
  return (handlers.kinds ?? [DEFAULT_KIND]).includes(kind);
}

/** movement slop before a press becomes a drag (clicks with jitter stay clicks) */
export const DRAG_THRESHOLD_PX: number = 4;

/**
 * the drag payload: the pressed tab, unless it is part of the current
 * multi-selection — then the whole selection drags. Pure (tested)
 */
export function decideDragPayload(current: DragTab[], pressed: DragTab): DragTab[] {
  const inSelection: boolean = current.some(
    (t: DragTab) => t.itemId === pressed.itemId && t.nodeId === pressed.nodeId);
  return inSelection ? current : [pressed];
}

/**
 * translate a slot in a RENDERED (filtered) item list to an index in the
 * UNFILTERED list — hidden items (disabled tools) shift every downstream
 * index otherwise (the 0f86ce1 sidebar-strip bug). Pure (tested)
 */
export function translateRenderedSlot(slot: number, rendered: string[], all: string[]): number {
  if (slot >= rendered.length) {
    const last: string | undefined = rendered[rendered.length - 1];
    return last !== undefined ? all.indexOf(last) + 1 : all.length;
  }
  return all.indexOf(rendered[slot]);
}

/**
 * reorder within ONE flat id list: remove the dragged ids, then insert them
 * (relative order kept) at `slot` — a position counted in the ORIGINAL list,
 * the way an over-indicator computes it. Pure (tested)
 */
export function reorderSlice(order: string[], draggedIds: string[], slot: number): string[] {
  const dragged: string[] = order.filter((id: string) => draggedIds.includes(id));
  if (dragged.length === 0) return [...order];
  const kept: string[] = order.filter((id: string) => !draggedIds.includes(id));
  // the slot was measured against the intact list — every dragged item that
  // sat before it shifts the insertion point left once removed
  const adjusted: number = slot - order.slice(0, slot).filter((id: string) => draggedIds.includes(id)).length;
  kept.splice(adjusted, 0, ...dragged);
  return kept;
}

/** the subset of DOMRect the drop-slot geometry reads (real DOMRects satisfy it) */
export interface SlotRect {
  left: number;
  right: number;
  width: number;
  top: number;
  bottom: number;
  height: number;
}

/**
 * the insertion slot for a pointer at `coord` (viewport x or y per `axis`) over a
 * strip of `rects`: the index of the first rect whose midpoint (along `axis`) the
 * pointer is before, or `rects.length` (append at the end) if past every midpoint.
 * The shared midpoint-strip geometry behind the icon rails (ActivityBar vertical,
 * ViewToolBarSideBar horizontal). Pure (tested)
 */
export function slotFromPointer(rects: ReadonlyArray<SlotRect>, coord: number, axis: 'x' | 'y'): number {
  for (let i = 0; i < rects.length; i++) {
    const r: SlotRect = rects[i];
    const mid: number = axis === 'x' ? r.left + r.width / 2 : r.top + r.height / 2;
    if (coord < mid) return i;
  }
  return rects.length;
}

/**
 * the drop indicator's position in the strip's container-relative coordinates: the
 * target rect's leading edge (left/top per `axis`) for an interior slot, or the last
 * rect's trailing edge (right/bottom) when appending. `containerStart` is the
 * container's leading edge; `scroll` (e.g. scrollLeft) is added back for a scrolled
 * strip. Caller guards `rects.length > 0`. Pure (tested)
 */
export function slotIndicatorPos(rects: ReadonlyArray<SlotRect>, slot: number, axis: 'x' | 'y', containerStart: number, scroll: number = 0): number {
  const edge: number = slot >= rects.length
                     ? (axis === 'x' ? rects[rects.length - 1].right : rects[rects.length - 1].bottom)
                     : (axis === 'x' ? rects[slot].left : rects[slot].top);
  return edge - containerStart + scroll;
}

// registry

const zones: Map<string, DragZoneHandlers> = new Map();

/**
 * drop zones register coordinate-based handlers on mount, keyed by their
 * element's `data-drag-zone` value; returns the unregister fn (call on
 * destroy). Nested zones win routing via closest() — no propagation games
 */
export function registerDragZone(zoneId: string, handlers: DragZoneHandlers): () => void {
  zones.set(zoneId, handlers);
  return (): void => {
    if (zones.get(zoneId) === handlers) zones.delete(zoneId);
  };
}

// edge auto-scroll

/**
 * drag-to-edge auto-scroll for a (possibly overflowing) tab strip: a rAF loop
 * keeps scrolling while the pointer holds at an edge. One loop per container
 */
const EDGE_ZONE: number = 44;
const SCROLL_STEP: number = 10;
const scrollDirs: Map<HTMLElement, number> = new Map();
const scrollRafs: Map<HTMLElement, number> = new Map();

export function edgeAutoScroll(container: HTMLElement, x: number): void {
  const rect: DOMRect = container.getBoundingClientRect();
  const dir: number = x < rect.left + EDGE_ZONE ? -1 : x > rect.right - EDGE_ZONE ? 1 : 0;
  scrollDirs.set(container, dir);
  if (dir !== 0 && !scrollRafs.has(container)) {
    const step = (): void => {
      const d: number = scrollDirs.get(container) ?? 0;
      if (d === 0) { scrollRafs.delete(container); return; }
      container.scrollLeft += d * SCROLL_STEP;
      scrollRafs.set(container, requestAnimationFrame(step));
    };
    scrollRafs.set(container, requestAnimationFrame(step));
  }
}

export function stopAllEdgeScroll(): void {
  for (const [container, raf] of scrollRafs) {
    cancelAnimationFrame(raf);
    scrollRafs.delete(container);
  }
  scrollDirs.clear();
}

// preview

function makePreview(label: string, count: number): HTMLElement {
  const el: HTMLElement = document.createElement('div');
  el.className = 'tab-drag-preview';
  el.textContent = count > 1 ? `${label}  +${count - 1}` : label;
  el.style.cssText = [
    'position: fixed', 'top: 0', 'left: 0', 'z-index: var(--z-drag)',
    'pointer-events: none',
    'padding: 4px 12px', 'border-radius: 8px',
    'background: var(--wb-accent-color-light)', 'color: var(--wb-text-color)',
    'border: 1px solid var(--wb-accent-text-color)',
    'font-size: 0.78rem', 'white-space: nowrap',
    'box-shadow: 0 2px 10px rgba(0,0,0,0.25)', 'opacity: 0.9',
  ].join(';');
  document.body.appendChild(el);
  return el;
}

// the machine

let suppressClick: boolean = false;

/**
 * `true` exactly once after a completed/cancelled drag — the source's click
 * handler consumes it to skip activation (a drag is not a click)
 */
export function consumeClickSuppression(): boolean {
  const s: boolean = suppressClick;
  suppressClick = false;
  return s;
}

/**
 * arm suppression for the click that follows THIS pointerup (dispatched in
 * the same task) — and auto-expire it, so a drag whose click never consults
 * the flag (drop over empty space, sources without click handlers) can't
 * leak suppression onto the NEXT legitimate click
 */
function armClickSuppression(): void {
  suppressClick = true;
  setTimeout((): void => { suppressClick = false; }, 0);
}

function resetIndicator(indicator: Writable<DragDropIndicator>): void {
  indicator.update((state) => ({
    ...state, visible: false, draggedData: [], closestNodeId: '', position: 0, dropDirection: null,
  }));
}

/** options for arming a press on any drag source */
export interface ArmOptions {
  /** the payload if this press becomes a drag (evaluated at threshold) */
  getPayload: () => DragTab[];
  /** preview label */
  label: string;
  /** the app's drag payload and drop indicator the drag seeds and clears */
  indicator: Writable<DragDropIndicator>;
  /** payload kind — routes only to zones accepting it (default: multiplex items) */
  kind?: string;
  /** presses on elements matching this selector never arm (e.g. close buttons) */
  ignoreSelector?: string;
  /**
   * called once when a DRAG finishes (drop, cancel, or escape — not plain
   * clicks): sources clear their local drag state here
   */
  onEnd?: () => void;
}

/**
 * arm a press on a drag source. Call from `onpointerdown`. The machine
 * attaches capture-scoped move/up/cancel listeners; nothing happens for a
 * plain click (threshold never crossed), a modifier-held press (group-select
 * intent), or a non-primary button
 */
export function armPress(e: PointerEvent, opts: ArmOptions): void {
  if (e.button !== 0) return;
  // modifier-held press = group-select intent (cmd/shift+click), never a drag
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (opts.ignoreSelector && (e.target as HTMLElement)?.closest?.(opts.ignoreSelector)) return;

  const source: HTMLElement = e.currentTarget as HTMLElement;
  const pointerId: number = e.pointerId;
  const startX: number = e.clientX;
  const startY: number = e.clientY;
  // snapshot the selection at press: if the pre-threshold sweep GROWS one
  // (WebKit anchors at the nearest selectable text even for unselectable press
  // points), begin() clears it -- but a selection the user made BEFOREHAND
  // survives the drag untouched.
  const selAtPress: string = String(document.getSelection() ?? '');

  let dragging: boolean = false;
  let preview: HTMLElement | null = null;
  let lastZoneId: string | null = null;
  // the body-class `user-select: none` clears/suppresses selection, but WebKit can still
  // EXTEND an in-flight selection as the pointer sweeps across the editor mid-drag —
  // preventDefault on selectstart stops a new selection from ever forming for the drag.
  const preventSelect = (ev: Event): void => ev.preventDefault();

  const kind: string = opts.kind ?? DEFAULT_KIND;

  function hitZone(x: number, y: number): { zoneId: string; handlers: DragZoneHandlers } | null {
    // walk OUT through nested zones until one accepts the payload kind — an
    // inner zone that doesn't take this payload shouldn't shadow an outer one
    let el: Element | null | undefined = document.elementFromPoint(x, y);
    while (el) {
      const zoneEl: Element | null | undefined = el.closest?.('[data-drag-zone]');
      if (!zoneEl) return null;
      const zoneId: string | null = zoneEl.getAttribute('data-drag-zone');
      const handlers: DragZoneHandlers | undefined = zoneId ? zones.get(zoneId) : undefined;
      if (zoneId && handlers && zoneAccepts(handlers, kind)) return { zoneId, handlers };
      el = zoneEl.parentElement;
    }
    return null;
  }

  function begin(x: number, y: number): void {
    dragging = true;
    const payload: DragTab[] = opts.getPayload();
    opts.indicator.set({
      visible: true, draggedData: payload, closestNodeId: '', position: 0, dropDirection: null,
    });
    preview = makePreview(opts.label, payload.length);
    document.body.classList.add('tab-pointer-dragging');
    document.addEventListener('selectstart', preventSelect);
    // clear a selection the pre-threshold sweep anchored (see selAtPress);
    // the body class prevents new ones for the drag's duration
    if (String(document.getSelection() ?? '') !== selAtPress) {
      document.getSelection()?.removeAllRanges();
    }
    log.scope('dnd').debug('drag begin', opts.label, 'payload:', payload.length);
    movePreview(x, y);
  }

  function movePreview(x: number, y: number): void {
    if (preview) preview.style.transform = `translate(${x + 10}px, ${y + 12}px)`;
  }

  function teardown(): void {
    source.removeEventListener('pointermove', onMove);
    source.removeEventListener('pointerup', onUp);
    source.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    try {
      source.releasePointerCapture(pointerId);
    } catch (e: unknown) {
      log.scope('dnd').debug('pointer capture release skipped (already released):', e);
    }
    stopAllEdgeScroll();
    if (preview) { preview.remove(); preview = null; }
    document.body.classList.remove('tab-pointer-dragging');
    document.removeEventListener('selectstart', preventSelect);
  }

  function onMove(me: PointerEvent): void {
    if (!dragging) {
      if (Math.hypot(me.clientX - startX, me.clientY - startY) < DRAG_THRESHOLD_PX) return;
      begin(me.clientX, me.clientY);
    } else {
      movePreview(me.clientX, me.clientY);
    }
    const hit = hitZone(me.clientX, me.clientY);
    if ((hit?.zoneId ?? null) !== lastZoneId) {
      // leaving a zone: notify it (zone-local indicators) + stop edge-scroll
      if (lastZoneId) zones.get(lastZoneId)?.leave?.();
      stopAllEdgeScroll();
      lastZoneId = hit?.zoneId ?? null;
    }
    if (hit) {
      hit.handlers.over(me.clientX, me.clientY);
    } else {
      opts.indicator.update((s) => ({ ...s, visible: false, dropDirection: null }));
    }
  }

  function onUp(ue: PointerEvent): void {
    const wasDragging: boolean = dragging;
    const hit = wasDragging ? hitZone(ue.clientX, ue.clientY) : null;
    teardown();
    if (!wasDragging) return;          // plain click — click event proceeds normally
    armClickSuppression();             // a drag is not a click
    if (hit) {
      log.scope('dnd').debug('drop', 'zone:', hit.zoneId);
      hit.handlers.drop(ue.clientX, ue.clientY);   // executes the move + resets the store
    } else {
      log.scope('dnd').debug('drop', 'outside zones — cancelled');
      resetIndicator(opts.indicator);
    }
    opts.onEnd?.();
  }

  function onCancel(): void {
    teardown();
    if (dragging) {
      armClickSuppression();
      log.scope('dnd').debug('drag cancelled (pointercancel)');
      resetIndicator(opts.indicator);
      opts.onEnd?.();
    }
  }

  function onKey(ke: KeyboardEvent): void {
    if (ke.key !== 'Escape') return;
    teardown();
    if (dragging) {
      armClickSuppression();
      log.scope('dnd').debug('drag cancelled (escape)');
      resetIndicator(opts.indicator);
      opts.onEnd?.();
    }
  }

  source.setPointerCapture(pointerId);
  source.addEventListener('pointermove', onMove);
  source.addEventListener('pointerup', onUp);
  source.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

/** tab-flavored arming: multi-select-aware payload, close-button ignored */
export function armTabPress(e: PointerEvent, tab: DragTab, label: string, indicator: Writable<DragDropIndicator>): void {
  armPress(e, {
    getPayload: (): DragTab[] => decideDragPayload(get(indicator).draggedData, tab),
    label,
    indicator,
    ignoreSelector: '.rm-tab-btn',
  });
}
