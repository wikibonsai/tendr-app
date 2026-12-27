// gui layout/list-clamping helpers — count- and width-driven middle/row clamping for
// wrapped bars (editor ancestor/children breadcrumb bars today; gui-level for reuse).
// No layout measurement here beyond the caller-supplied offsets/widths, so the clamp
// stays deterministic across pane widths.

export interface ClampedList {
  clamped: boolean;
  head: string[];
  tail: string[];
  hidden: number;
}

/** the rendered row count of a wrapped list, and how many items fall past the max rows */
export interface RowClamp {
  rows: number;
  hidden: number;
}

/**
 * group items into rendered rows by their measured offsetTop (flex-wrap rows
 * share a top) and count the items falling past `maxRows`
 */
export function clampRows(itemTops: number[], maxRows: number): RowClamp {
  const rowTops: number[] = [];
  let hidden: number = 0;
  for (const top of itemTops) {
    let idx: number = rowTops.indexOf(top);
    if (idx === -1) {
      rowTops.push(top);
      idx = rowTops.length - 1;
    }
    if (idx >= maxRows) hidden++;
  }
  return { rows: rowTops.length, hidden };
}

/**
 * keep `head` items from the front and `tail` from the back, hiding the middle.
 * only clamps when >= 2 items would hide — an ellipsis standing in for a single
 * item costs the same space it saves
 */
export function clampMiddle(items: string[], head: number, tail: number): ClampedList {
  const hidden: number = items.length - head - tail;
  if (hidden < 2) {
    return { clamped: false, head: items, tail: [], hidden: 0 };
  }
  return {
    clamped: true,
    head: items.slice(0, head),
    tail: tail > 0 ? items.slice(-tail) : [],
    hidden,
  };
}

/**
 * counts-only result of a WIDTH-driven middle clamp: the caller slices the current
 * list (so head/tail can't go stale between measure and render)
 */
export interface WidthClamp {
  clamped: boolean;
  headCount: number;
  tailCount: number;
  hidden: number;
}

/** per-crumb measured widths feeding clampToWidth */
export interface CrumbWidths {
  /**
   * `items[i]` is the full horizontal ADVANCE of ancestor i: its label span + trailing
   * separator + all margins/gaps, measured left edge to left edge (offsetWidth drops margins)
   */
  items: number[];
  /** the always-shown title */
  current: number;
  /** what the `…` toggle (+ its separator) advance costs when clamped */
  ellipsis: number;
}

/**
 * width-driven middle clamp: keep as many crumbs from BOTH ends as fit in `avail`,
 * hiding the middle behind a `…`. Greedy, alternating front/back so both ends stay
 * visible (root-side situates, nearest-parent locates). Returns unclamped when the
 * whole trail fits `avail`; otherwise the widest clamped form that fits (down to
 * `… > current`). Unlike clampMiddle this is count-agnostic — a short trail still
 * clamps when the pane is narrow enough to need it.
 *
 * `caretReserve` is the width the collapse caret occupies — it's only on screen when
 * clamped, so it's subtracted from the packing budget but NOT from the fits-whole test
 * (an all-shown trail needs no caret and can use the full width)
 */
export function clampToWidth(
  items: string[],
  widths: CrumbWidths,
  avail: number,
  caretReserve: number = 0,
): WidthClamp {
  const n: number = items.length;
  const unclamped: WidthClamp = { clamped: false, headCount: n, tailCount: 0, hidden: 0 };
  if (n === 0) return unclamped;
  const totalAll: number = widths.items.reduce((a: number, b: number) => a + b, 0) + widths.current;
  if (totalAll <= avail) return unclamped;

  // must clamp — the caret + the `…` are both on screen now, so reserve both up front
  const packAvail: number = avail - caretReserve;
  let used: number = widths.current + widths.ellipsis;
  let headCount: number = 0;
  let tailCount: number = 0;
  let fi: number = 0;
  let bi: number = n - 1;
  let frontOpen: boolean = true;
  let backOpen: boolean = true;
  let takeFront: boolean = true;
  while ((frontOpen || backOpen) && fi <= bi) {
    if (takeFront && frontOpen) {
      if (used + widths.items[fi] <= packAvail) { used += widths.items[fi]; headCount++; fi++; }
      else frontOpen = false;
    } else if (!takeFront && backOpen) {
      if (used + widths.items[bi] <= packAvail) { used += widths.items[bi]; tailCount++; bi--; }
      else backOpen = false;
    }
    takeFront = !takeFront;
  }
  const hidden: number = n - headCount - tailCount;
  if (hidden <= 0) return unclamped; // the ellipsis reserve was the only overflow
  return { clamped: true, headCount, tailCount, hidden };
}
