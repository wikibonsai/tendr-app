/** what the knowtree's status badge and its popover (KnowtreeStatus) show */
export interface KnowtreeStatusView {
  kind: 'error' | 'warn';
  /** the warnings; null for an error, which shows the sigil alone */
  count: number | null;
  /** the badge's accessible name: the count in words, and what a click opens */
  label: string;
  /** the popover's text: the error, or the grouped warnings */
  detail: string;
}

/**
 * presentational decision for the knowtree's status badge (KnowtreeStatus). Pure so it's unit
 * testable without rendering Svelte. A fatal `error` takes precedence over the warnings;
 * `warnings` counts the diagnostics `warn` groups. Neither shows nothing (null)
 */
export function knowtreeStatusView(
  error: string | null,
  warn: string | null,
  warnings: number,
): KnowtreeStatusView | null {
  if (error) {
    return { kind: 'error', count: null, label: 'the knowtree build failed: open the knowtree log', detail: error };
  }
  if (warn) {
    return {
      kind: 'warn',
      count: warnings,
      label: `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}: open the knowtree log`,
      detail: warn,
    };
  }
  return null;
}
