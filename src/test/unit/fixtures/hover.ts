/**
 * the tooltip a pointer resting on an element shows. jsdom has no hit testing, so this
 * follows the browser's rules: an element with `pointer-events: none` passes the pointer
 * to the box under it (its parent, for a row inside a menu), and the tooltip is the
 * nearest title, where an empty title means none
 */

/** the tooltip text over `el`, or '' for none; load the component's css first (component-css.ts) */
export function hoverText(el: HTMLElement): string {
  let hit: HTMLElement = el;
  while (getComputedStyle(hit).pointerEvents === 'none' && hit.parentElement) {
    hit = hit.parentElement;
  }
  const titled: Element | null = hit.closest('[title]');
  return titled ? (titled.getAttribute('title') as string) : '';
}
