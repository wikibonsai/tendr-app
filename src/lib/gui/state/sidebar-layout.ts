/**
 * sidebar layout arithmetic: the three-pane [left, main, right] width + visibility math
 * behind the splitpane resize, the corner toggles, and the collapse-on-zero guard. Pure +
 * immutable, so the sidebars store (sidebars.ts) holds the state and applies the returned
 * values; the multiplex flexRatio side-effect stays with the page
 */

/** a sidebar beside the main column */
export type SidebarSide = 'left' | 'right';

/** the [left, main, right] pane widths (percent, summing to ~100) + visibility */
export interface SidebarState {
  widths: number[];              // length 3: [left, main, right]
  leftVisible: boolean;
  rightVisible: boolean;
  lastLeftWidth: number;         // width to restore a collapsed left sidebar to
  lastRightWidth: number;        // width to restore a collapsed right sidebar to
}

const MIN_VISIBLE_WIDTH: number = 5;

/**
 * resolve a splitpane resize to the next sidebar state, or null to reject it (the
 * component keeps its current state). Rejects a non-three-pane payload and any
 * resize that would collapse a still-visible sidebar to ~zero (< 1). Dragging a
 * hidden sidebar open (>= 1) flips it visible and adopts the dragged width, clamped
 * to MIN_VISIBLE_WIDTH with the delta taken from the main pane
 */
export function resolveResize(sizes: number[], state: SidebarState): SidebarState | null {
  if (sizes.length !== 3) return null;
  // guard: don't let visible sidebars collapse to zero from resize
  if (state.leftVisible && sizes[0] < 1) return null;
  if (state.rightVisible && sizes[2] < 1) return null;

  const widths: number[] = [...sizes];
  let leftVisible: boolean = state.leftVisible;
  let rightVisible: boolean = state.rightVisible;
  let lastLeftWidth: number = state.lastLeftWidth;
  let lastRightWidth: number = state.lastRightWidth;

  // dragging a closed sidebar open → flip it visible (updates the icon) and adopt
  // the dragged width as the saved/restore position, moving any sub-min delta from
  // the main pane to keep the total at 100.
  if (!state.leftVisible && widths[0] >= 1) {
    if (widths[0] < MIN_VISIBLE_WIDTH) { widths[1] -= (MIN_VISIBLE_WIDTH - widths[0]); widths[0] = MIN_VISIBLE_WIDTH; }
    leftVisible = true;
    lastLeftWidth = widths[0];
  }
  if (!state.rightVisible && widths[2] >= 1) {
    if (widths[2] < MIN_VISIBLE_WIDTH) { widths[1] -= (MIN_VISIBLE_WIDTH - widths[2]); widths[2] = MIN_VISIBLE_WIDTH; }
    rightVisible = true;
    lastRightWidth = widths[2];
  }

  return { widths, leftVisible, rightVisible, lastLeftWidth, lastRightWidth };
}

/**
 * toggle one sidebar: collapsing a visible side remembers its width (or, if already
 * zero, restores the remembered one), folds it into the main pane, and zeroes it;
 * expanding a hidden side restores its last width, taken back from the main pane
 */
export function toggleSidebarState(side: SidebarSide, state: SidebarState): SidebarState {
  const widths: number[] = [...state.widths];
  let { leftVisible, rightVisible, lastLeftWidth, lastRightWidth } = state;

  if (side === 'left') {
    if (leftVisible) {
      if (widths[0] !== 0) { lastLeftWidth = widths[0]; } else { widths[0] = lastLeftWidth; }
      widths[1] = widths[1] + widths[0];
      widths[0] = 0;
    } else {
      widths[0] = lastLeftWidth;
      widths[1] = widths[1] - widths[0];
    }
    leftVisible = !leftVisible;
  }

  if (side === 'right') {
    if (rightVisible) {
      if (widths[2] !== 0) { lastRightWidth = widths[2]; } else { widths[2] = lastRightWidth; }
      widths[1] = widths[1] + widths[2];
      widths[2] = 0;
    } else {
      widths[2] = lastRightWidth;
      widths[1] = widths[1] - widths[2];
    }
    rightVisible = !rightVisible;
  }

  return { widths, leftVisible, rightVisible, lastLeftWidth, lastRightWidth };
}

/**
 * mark a side hidden when its width has been dragged to zero — but only from an
 * explicit collapse, so callers apply this after a resize recalculation, not during
 */
export function collapsedFromZero(widths: number[], leftVisible: boolean, rightVisible: boolean): { leftVisible: boolean; rightVisible: boolean } {
  return {
    leftVisible: widths[0] <= 0 ? false : leftVisible,
    rightVisible: widths[2] <= 0 ? false : rightVisible,
  };
}
