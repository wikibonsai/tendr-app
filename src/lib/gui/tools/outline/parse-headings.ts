import { twine } from '@wikibonsai/synth-core';

import { nestByLevel, type HeadingNode } from './nest';

/**
 * Parse markdown content into a nested heading tree.
 * DETECTION rides twine-utils getHeaders (the single header scanner: strict
 * CommonMark atx + setext, fence-aware); NESTING is the outline's shared
 * nestByLevel (also used by parse-keys), so headings + toml/yaml keys nest
 * identically
 */
export function parseHeadings(mkdn: string): HeadingNode[] {
  const flat: { level: number; text: string; line: number }[] =
    twine.getHeaders(mkdn).map((h: twine.HeaderMatch) => ({ level: h.level, text: h.text, line: h.line }));
  return nestByLevel(flat);
}
