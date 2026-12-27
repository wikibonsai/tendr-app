/**
 * App look: how the window is laid out and framed, as opposed to the color theme.
 *
 *   classic  panes, tab bar, and toolbars meet at 1px separator lines.
 *   islands  sidebars, main, and tabs float as rounded islands on a frame,
 *            separated by negative space instead of lines.
 *
 * The look rides `<html data-look>`; app.css keys the `--chrome-*` tokens and
 * every islands-only rule off it, so each palette theme works under both looks.
 */
export type Look = 'classic' | 'islands';

export const LOOKS: readonly Look[] = ['classic', 'islands'];
export const DEFAULT_LOOK: Look = 'islands';

export interface LookResolution {
  look: Look;
  /** set when a saved value exists but is not a known look. */
  error?: string;
}

function isLook(v: unknown): v is Look {
  return typeof v === 'string' && (LOOKS as readonly string[]).includes(v);
}

/** the look to apply from a saved settings value; absent = the default. */
export function resolveLook(saved: unknown): LookResolution {
  if (saved === undefined) return { look: DEFAULT_LOOK };
  if (isLook(saved)) return { look: saved };
  return {
    look: DEFAULT_LOOK,
    error: `unknown look "${String(saved)}" (expected: ${LOOKS.join(', ')})`,
  };
}

export function applyLook(root: HTMLElement, look: Look): void {
  root.setAttribute('data-look', look);
}
