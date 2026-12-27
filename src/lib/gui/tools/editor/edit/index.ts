/**
 * edit mode — raw source.
 *
 * The editor's mode triple lives in sibling dirs over one substrate:
 *
 *   codemirror/  the substrate: CodeMirrorEditor + lang stack, theme,
 *                search, completion — always mounted in ✏️ and 👁
 *   edit/        ✏️ raw source     = the substrate with NO overlay
 *   live/        👁 live edit      = the substrate + liveEditing() overlay
 *   preview/     📖 rendered pane  = a different surface entirely (no CM)
 *
 * Edit mode is deliberately empty today — this module exists to make the
 * triple explicit and to home future source-only affordances (indent
 * guides, source-lint gutters, …)
 */

import type { Extension } from '@codemirror/state';
import { listHangingIndent } from './list-indent';

/** the edit-mode extension set over the bare substrate */
export function editMode(): Extension[] {
  // hanging-indent for wrapped list/quote lines so continuations don't wrap to
  // the left of the bullet (E1). Live/preview render lists structurally, so this
  // is edit-mode only.
  return [listHangingIndent()];
}
