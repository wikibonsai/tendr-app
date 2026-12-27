/**
 * cursor physics for live mode: in a conceal-heavy editor, motion commands
 * that consult VISUAL GEOMETRY are unreliable around widgets; the stable
 * basis is DOC-coordinate resolution + selection-driven reveal. Owns:
 *
 *  - vertical steps (ArrowUp/Down): doc-line stop resolution; visible lines
 *    between blocks are stops, hidden blocks are entered (math → the tex
 *    body, via the construct registry's entryPos)
 *  - line edges (Cmd+Left/Right): visual-line boundary when it stays on the
 *    current doc line (wrap-aware, E3), else the geometry-free doc-line edge
 *  - the repeat-skid guard: stale queued key-repeats are dropped ("stop
 *    means stop", no sliding after release)
 *  - click entry: math lands inside the delimiters; block widgets land
 *    PROPORTIONALLY (click's Y fraction picks the matching source line)
 *
 * NO atomicRanges — deliberately. Line-reveal makes them unnecessary (any
 * cursor landing inside a hidden span reveals its line), and they were
 * actively harmful: multi-line atomics teleported vertical motion to far
 * edges; single-line atomics shoved goal-column landings to span edges
 */

import { EditorView, keymap } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { Decoration } from '@codemirror/view';
import { cursorLineUp, cursorLineDown } from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import { revealField } from './reveal';
import { constructByName } from './constructs';
import { log } from '$lib/system/logger';

const clog = log.scope('cursor');

/**
 * where entry into a span lands the cursor: the owning construct's entryPos
 * (math → tex body) or the default goal-column landing on the near line
 * (the reveal makes it ordinary text)
 */
function entryPos(
  state: EditorState,
  from: number,
  to: number,
  d: Decoration,
  forward: boolean,
  head: number,
): number {
  const name: string | undefined = d.spec.liveConstruct as string | undefined;
  const custom = name ? constructByName(name)?.entryPos : undefined;
  if (custom) return custom(state, from, to, forward, head);
  const target = forward ? state.doc.lineAt(from) : state.doc.lineAt(to);
  const col: number = head - state.doc.lineAt(head).from;
  return target.from + Math.min(col, target.length);
}

/**
 * the next vertical stop from `before`, resolved on DOC lines (never visual
 * geometry): the adjacent line either
 *   - is fully covered (up to whitespace) by a replace span → enter the
 *     span (construct entryPos), or
 *   - is visible → stop ON it at goal column. This is what span-edge
 *     clamping overshot: a visible line BETWEEN blocks (a heading after a
 *     callout) is a stop.
 * Pure (tested). Returns null only at the doc boundary
 */
export function findVerticalStop(
  state: EditorState,
  deco: DecorationSet,
  before: number,
  forward: boolean,
): number | null {
  const startLine = state.doc.lineAt(before);
  const goal: number = before - startLine.from;
  const targetNum: number = startLine.number + (forward ? 1 : -1);
  if (targetNum < 1 || targetNum > state.doc.lines) return null;
  const line = state.doc.line(targetNum);
  let covering: { from: number; to: number; d: Decoration } | null = null;
  deco.between(line.from, line.to, (from: number, to: number, d: Decoration) => {
    if (from >= to) return; // point widgets (embed renders) aren't content
    const head: string = state.sliceDoc(line.from, Math.min(Math.max(from, line.from), line.to));
    const tail: string = state.sliceDoc(Math.max(Math.min(to, line.to), line.from), line.to);
    if (head.trim() === '' && tail.trim() === '') {
      covering = { from, to, d };
      return false;
    }
    return;
  });
  if (covering !== null) {
    const c: { from: number; to: number; d: Decoration } = covering;
    return entryPos(state, c.from, c.to, c.d, forward, before);
  }
  return line.from + Math.min(goal, line.length);
}

/**
 * vertical step, resolved on DOC lines: let CM's visual motion act first —
 * accept its result ONLY for sane steps (same doc line = wrap-row motion,
 * or exactly the adjacent doc line). Anything else (refusal, or a skip
 * across collapsed blocks / visible lines between them) is re-resolved by
 * findVerticalStop on the PRE-motion state. One keypress, one line —
 * always
 */
export function verticalStep(forward: boolean) {
  const fallback = forward ? cursorLineDown : cursorLineUp;
  return (view: EditorView): boolean => {
    const state: EditorState = view.state;
    const sel = state.selection.main;
    if (!sel.empty) return false;
    const before: number = sel.head;
    const beforeLine: number = state.doc.lineAt(before).number;
    const deco: DecorationSet | undefined = state.field(revealField, false);
    let moved: boolean = false;
    try {
      moved = fallback(view);
    } catch (e: unknown) {
      clog.debug('visual line motion refused (view unmeasured):', e);
    }
    const after: number = view.state.selection.main.head;
    const afterLine: number = view.state.doc.lineAt(after).number;
    if (moved && after !== before && Math.abs(afterLine - beforeLine) <= 1) {
      return true;
    }
    if (!deco) return moved;
    // CM refused or skipped — resolve against the PRE-motion document
    const stop: number | null = findVerticalStop(state, deco, before, forward);
    if (stop === null) return moved; // doc boundary
    const goal: number = before - state.doc.lineAt(before).from;
    view.dispatch({
      selection: EditorSelection.cursor(stop, 0, undefined, goal),
      scrollIntoView: true,
      userEvent: 'select',
    });
    return true;
  };
}

/**
 * the pure E3 decision: pick the line-edge motion target from the deterministic
 * doc-line edge and the (optional) wrap-aware visual boundary. Prefer the visual
 * boundary ONLY when it stays on the current DOC line — a genuine wrapped-row
 * move; otherwise CM's geometry misfired around a live-mode widget ("lands on
 * other lines entirely") and the doc edge is the safe answer. `visual` is null
 * when geometry is unavailable (unmeasured view in tests). Extracted so both
 * branches are testable without a laid-out view
 */
export function chooseLineEdge(
  docEdge: number,
  visual: number | null,
  visualDocLine: number | null,
  currentDocLine: number,
): number {
  if (visual === null || visualDocLine === null) return docEdge;
  return visualDocLine === currentDocLine ? visual : docEdge;
}

/**
 * move to the line edge on Cmd+Left/Right (E3). Prefer the wrap-aware VISUAL-line boundary
 * so ⌘⇧→ stops at the CURRENT wrapped row, not the whole logical line — BUT
 * CM's boundary resolution consults geometry, which misfires around live-mode
 * widgets ("lands on other lines entirely"). So accept the visual boundary
 * ONLY when it stays on the current DOC line (see chooseLineEdge); else fall
 * back to the deterministic doc-line edge. Unmeasured views (tests) throw
 * → doc edge. Set the dev-panel log level to `debug` to trace the decision
 */
export function lineEdge(forward: boolean, extend: boolean) {
  return (view: EditorView): boolean => {
    const state: EditorState = view.state;
    const sel = state.selection.main;
    const line = state.doc.lineAt(sel.head);
    const docEdge: number = forward ? line.to : line.from;
    let visual: number | null = null;
    let visualDocLine: number | null = null;
    try {
      visual = view.moveToLineBoundary(sel, forward).head;
      visualDocLine = state.doc.lineAt(visual).number;
      clog.debug('lineEdge', { forward, head: sel.head, docLine: line.number, docEdge, visual, sameDocLine: visualDocLine === line.number });
    } catch {
      clog.debug('lineEdge: no geometry (unmeasured view) → doc edge', { forward, docEdge });
    }
    const target: number = chooseLineEdge(docEdge, visual, visualDocLine, line.number);
    if (target === sel.head && sel.empty) return true; // already there — still consume
    view.dispatch({
      selection: extend ? EditorSelection.range(sel.anchor, target) : EditorSelection.cursor(target),
      scrollIntoView: true,
      userEvent: 'select',
    });
    return true;
  };
}

/**
 * ice-skid guard: held-arrow key-repeat generates events faster than each
 * step's reveal/collapse layout settles, so keydowns BUFFER — and after key
 * release the backlog keeps draining as movement (the "sliding on ice"
 * feel). A repeat event is a skid if it sat in the queue longer than
 * REPEAT_STALE_MS: its timeStamp lags the clock. Fresh presses (repeat or
 * not) are never affected — when the editor keeps up, lag is ~a frame
 */
export const REPEAT_STALE_MS = 40;
export function isStaleRepeat(repeat: boolean, key: string, timeStamp: number, now: number): boolean {
  if (!repeat) return false;
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return false;
  return now - timeStamp > REPEAT_STALE_MS;
}

const repeatSkidGuard = EditorView.domEventHandlers({
  keydown(event: KeyboardEvent): boolean {
    if (!isStaleRepeat(event.repeat, event.key, event.timeStamp, performance.now())) return false;
    event.preventDefault();
    return true; // swallow the stale queued repeat — stop means stop
  },
});

const motionKeymap = keymap.of([
  { key: 'ArrowDown', run: verticalStep(true) },
  { key: 'ArrowUp', run: verticalStep(false) },
  { mac: 'Cmd-ArrowLeft', run: lineEdge(false, false), shift: lineEdge(false, true), preventDefault: true },
  { mac: 'Cmd-ArrowRight', run: lineEdge(true, false), shift: lineEdge(true, true), preventDefault: true },
]);

/**
 * click-to-edit for our widgets — deterministic entry, no reliance on CM's
 * boundary mapping. Math drops the cursor inside the delimiters; block
 * widgets (callouts/embeds/mermaid) land PROPORTIONALLY: the click's Y
 * fraction picks the matching source line, so clicking the middle of a
 * callout puts the cursor mid-quote instead of at the block edge
 */
const widgetClickEntry = EditorView.domEventHandlers({
  mousedown(event: MouseEvent, view: EditorView): boolean {
    const target = event.target as HTMLElement;
    const mathEl: HTMLElement | null = target.closest('.cm-live-math');
    if (mathEl) {
      const pos: number = view.posAtDOM(mathEl);
      const delim: number = mathEl.classList.contains('cm-live-math-display') ? 2 : 1;
      view.dispatch({ selection: { anchor: pos + delim }, userEvent: 'select' });
      view.focus();
      event.preventDefault();
      return true;
    }
    // frontmatter: deterministic entry — the collapsed ⋯ marker is one line
    // tall, so proportional landing is meaningless; drop the cursor on the
    // first yaml line (reveals the whole block raw)
    const fmEl: HTMLElement | null = target.closest('.cm-live-frontmatter');
    if (fmEl) {
      const line = view.state.doc.line(Math.min(2, view.state.doc.lines));
      view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true, userEvent: 'select' });
      view.focus();
      event.preventDefault();
      return true;
    }
    // caml fold: same one-line marker, so land on the run's first line (unfolds it)
    const camlEl: HTMLElement | null = target.closest('.cm-live-caml-fold');
    if (camlEl) {
      const line = view.state.doc.lineAt(view.posAtDOM(camlEl));
      view.dispatch({ selection: { anchor: line.from }, userEvent: 'select' });
      view.focus();
      event.preventDefault();
      return true;
    }
    const blockEl: HTMLElement | null = target.closest('.cm-live-callout-block, .cm-live-embed, .cm-live-mermaid');
    if (!blockEl) return false;
    const pos: number = view.posAtDOM(blockEl);
    let from: number = pos;
    let to: number = pos;
    view.state.field(revealField, false)?.between(pos, pos, (f: number, t: number) => {
      if (f < t) { from = f; to = t; return false; }
      return;
    });
    const rect: DOMRect = blockEl.getBoundingClientRect();
    const frac: number = rect.height > 0
                       ? Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
                       : 0;
    const startLine: number = view.state.doc.lineAt(from).number;
    const endLine: number = view.state.doc.lineAt(to).number;
    const line = view.state.doc.line(startLine + Math.round(frac * (endLine - startLine)));
    // no scrollIntoView — the pointer-freeze thaw pins the screen position
    view.dispatch({ selection: { anchor: line.to }, userEvent: 'select' });
    view.focus();
    event.preventDefault();
    return true;
  },
});

/** the cursor-physics extension set */
export function cursorBundle() {
  return [repeatSkidGuard, motionKeymap, widgetClickEntry];
}
