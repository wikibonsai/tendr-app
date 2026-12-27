/**
 * viewport-aware popover / menu placement. Clamps a popup position so it stays
 * fully on screen — flips past the right/bottom edge, clamps to >= 0. Used by
 * the context menus, hover previews, tooltips, and the rename input
 */

export interface PopupPosition {
  left: number;
  top: number;
}

/**
 * calculate a popup position that stays within the viewport.
 *
 * If the popup would overflow the right/bottom edge, it flips to
 * the opposite side of the anchor point. The result is always
 * clamped to >= 0. `x` and `y` are the anchor (e.g. the cursor's clientX and clientY),
 * `width` and `height` the popup's measured or estimated size, and `padding` the gap
 * between anchor and popup edge
 */
export function clampToViewport(
  x: number,
  y: number,
  width: number,
  height: number,
  padding: number = 0,
): PopupPosition {
  const vw: number = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh: number = typeof window !== 'undefined' ? window.innerHeight : 800;

  const left: number = (x + padding + width > vw)
                     ? Math.max(0, x - width - padding)
                     : x + padding;

  const top: number = (y + padding + height > vh)
                    ? Math.max(0, y - height - padding)
                    : y + padding;

  return { left, top };
}
