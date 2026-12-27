/** reveal arbitration state for a virtualized tree's "follow the active row" behavior */
export interface RevealArb {
  /** true once a real post-mount navigation has occurred (then every change reveals) */
  armed: boolean;
  /** the active key captured at mount — swallowed once so return-to-view doesn't jump */
  bootKey: string | null;
}

export function initRevealArb(): RevealArb {
  return { armed: false, bootKey: null };
}

/**
 * decide whether the active row `key` scrolls into view, and answer the next state. A file
 * selection reveals; returning to a hidden view restores its scroll position instead of
 * jumping to the active file. So on (re)mount the first key is swallowed (no reveal), reveal
 * engages once the key changes from it (a real post-mount navigation), and every change after
 * that reveals, whether or not the saved scroll survived. An empty key never reveals
 */
export function planReveal(arb: RevealArb, key: string | null): { reveal: boolean; arb: RevealArb } {
  if (!key) { return { reveal: false, arb }; }
  if (arb.armed) { return { reveal: true, arb }; }
  if (arb.bootKey === null) { return { reveal: false, arb: { armed: false, bootKey: key } }; } // swallow boot
  if (key === arb.bootKey) { return { reveal: false, arb }; }                                   // unchanged (refresh)
  return { reveal: true, arb: { armed: true, bootKey: arb.bootKey } };                          // changed → navigate
}
