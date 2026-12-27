/**
 * editor scroll + caret persistence — extracted from CodeMirrorEditor.svelte.
 *
 * The tool host remounts the editor on every tab switch, so scroll offset
 * and caret must be persisted per-file and re-applied after CM6 has measured. Two
 * subtleties this owns:
 *   - SHADOW values (liveScrollTop / liveScrollFraction): the destroy-time save can
 *     run against an already-DETACHED scrollDOM (reads 0 / height 0). The shadows —
 *     recorded from the last ATTACHED scroll and the restore's landing — are the
 *     truthful 0-fallbacks, so a returning tab doesn't reopen at the top.
 *   - RESTORE loop: CM6's doc-height estimate converges async and focus's caret
 *     reveal fights the offset, so restore re-asserts the FRACTION (shared currency
 *     with the preview pane) once per measure cycle until it survives a few cycles.
 *
 * A plain factory (deps injected: the live view, the per-file key, the view-state
 * store) so the logic is unit-testable off-component; CodeMirrorEditor keeps only
 * the listener wiring (onMount add, onDestroy cancel+save+remove)
 */
import type { EditorView } from '@codemirror/view';
import { createDebounced } from '$lib/gui/reactive/debounced';

/** the persisted scroll/caret shape (a slice of the tool-state ViewState) */
export interface ScrollStateSaved {
  scrollTop?: number;
  scrollFraction?: number;
  selHead?: number;
}

export interface CmScrollStateDeps {
  /** the live CM view (null before mount / after destroy) */
  getView: () => EditorView | null;
  /** persistence key for the active file, or null when there is no current file */
  getKey: () => string | null;
  getSaved: (key: string) => ScrollStateSaved;
  setSaved: (key: string, partial: ScrollStateSaved) => void;
  /** optional debug logger (component wires `log.scope('editor').debug`) */
  log?: (...args: unknown[]) => void;
  /** debounce window for scroll-driven saves (default 300ms) */
  debounceMs?: number;
}

export interface CmScrollState {
  /** persist the current scroll offset + caret (skips while restoring / detached) */
  save(): void;
  /** re-apply the saved scroll fraction across measure cycles once the view mounts */
  restore(): void;
  /** scroll-listener handler: track the live shadows + schedule a debounced save */
  onScroll(): void;
  /** the saved caret head to reveal on (re)activation, if still a valid offset */
  savedHead(contentLength: number): number | undefined;
  /** cancel a pending debounced save (call before the final destroy-time save) */
  cancelPending(): void;
  /**
   * reset the live scrollTop shadow on an in-place file switch — the incoming file's
   * position is re-established by the ensuing restore() / first scroll, so the outgoing
   * file's shadow must not leak into a detached save under the new key
   */
  resetShadows(): void;
  /** true while a restore is re-asserting (used to gate save + shadow tracking) */
  isRestoring(): boolean;
}

/**
 * resolve the caret head to restore: the saved head when it's a valid offset into
 * the current content, else undefined (focus then falls back to the top). Pure
 */
export function resolveSavedHead(saved: ScrollStateSaved | null, contentLength: number): number | undefined {
  return saved && typeof saved.selHead === 'number' && saved.selHead <= contentLength
       ? saved.selHead
       : undefined;
}

/** the absolute scroll offset for a 0..1 fraction of the scrollable height. Pure */
export function restoreTargetTop(frac: number, scrollHeight: number, clientHeight: number): number {
  return frac * (scrollHeight - clientHeight);
}

export function createCmScrollState(deps: CmScrollStateDeps): CmScrollState {
  const { getView, getKey, getSaved, setSaved, log } = deps;
  const scrollSave = createDebounced(deps.debounceMs ?? 300);

  // while a restore re-asserts across measure cycles, the scroll listener fires with
  // intermediate (clamped) offsets — don't let those overwrite the saved position.
  let restoringScroll: boolean = false;
  // shadows of the last ATTACHED scroll — truthful 0-fallbacks for a detached save.
  let liveScrollTop: number = 0;
  let liveScrollFraction: number = 0;

  function save(): void {
    const view = getView();
    const key = getKey();
    if (!view || !key || restoringScroll) return;
    const domTop: number = view.scrollDOM.scrollTop;
    // NO zero-guard: the liveScrollTop fallback answers detached reads truthfully, so
    // a legitimate scroll-back-to-top is saved instead of dropped.
    const scrollTop: number = domTop > 0 ? domTop : liveScrollTop;
    const maxScroll: number = view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight;
    // detached scrollDOM → maxScroll 0 → fall back to the shadowed fraction so an
    // edit→preview toggle doesn't persist a bogus 0 and open the preview at the top.
    const scrollFraction: number = maxScroll > 0 ? scrollTop / maxScroll : liveScrollFraction;
    // persist the caret too, so focus() on re-activation reveals where the reader left off.
    const selHead: number = view.state.selection.main.head;
    setSaved(key, { scrollTop, scrollFraction, selHead });
    log?.('scroll saved', key, scrollTop, 'frac', scrollFraction.toFixed(3),
      domTop === 0 && scrollTop > 0 ? '(detached; live fallback)' : '');
  }

  function restore(): void {
    const view = getView();
    const key = getKey();
    if (!view || !key) return;
    // restore from the FRACTION (shared currency with the preview pane), recomputing
    // the target each cycle from the current (converging) doc height.
    const frac: number = getSaved(key).scrollFraction || 0;
    if (frac <= 0) return;
    let cycles: number = 0;
    let stable: number = 0;
    restoringScroll = true;
    const done = (): void => {
      restoringScroll = false;
      // record BOTH shadows at the landing — a programmatic restore suppresses onScroll,
      // so without this the shadows stay stale and the next detached save persists 0.
      const v = getView();
      if (v) {
        liveScrollTop = v.scrollDOM.scrollTop;
        const maxScroll: number = v.scrollDOM.scrollHeight - v.scrollDOM.clientHeight;
        if (maxScroll > 0) liveScrollFraction = liveScrollTop / maxScroll;
      }
      log?.('scroll restored', key, frac, '->', getView()?.scrollDOM.scrollTop);
    };
    const apply = (): void => {
      const v = getView();
      if (!v) { restoringScroll = false; return; }
      const top: number = restoreTargetTop(frac, v.scrollDOM.scrollHeight, v.scrollDOM.clientHeight);
      if (Math.abs(v.scrollDOM.scrollTop - top) > 1) {
        v.scrollDOM.scrollTop = top;
        stable = 0;
      } else {
        stable++;
      }
      if (stable >= 3 || cycles++ >= 20) { done(); return; }
      requestAnimationFrame((): void => {
        const vv = getView();
        if (vv) vv.requestMeasure({ read: () => null, write: apply });
        else restoringScroll = false;
      });
    };
    view.requestMeasure({ read: () => null, write: apply });
  }

  function onScroll(): void {
    // restore-in-flight writes (possibly clamped) also land here — only track settled scrolls.
    const view = getView();
    if (view && !restoringScroll) {
      liveScrollTop = view.scrollDOM.scrollTop;
      const maxScroll: number = view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight;
      if (maxScroll > 0) liveScrollFraction = liveScrollTop / maxScroll;
    }
    scrollSave.schedule(save);
  }

  function savedHead(contentLength: number): number | undefined {
    const key = getKey();
    return key ? resolveSavedHead(getSaved(key), contentLength) : undefined;
  }

  function cancelPending(): void {
    scrollSave.cancel();
  }

  function resetShadows(): void {
    liveScrollTop = 0;
  }

  function isRestoring(): boolean {
    return restoringScroll;
  }

  return { save, restore, onScroll, savedHead, cancelPending, resetShadows, isRestoring };
}
