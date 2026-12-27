/**
 * re-tag the whole GFM task item (`Task/...` = the `[x] done` node + descendants) onto taskTag.
 * @lezer/markdown propagates tags.list to EVERY list descendant, which cm-theme colors with the
 * CAML value teal — so recoloring just the marker left the task text teal. Tagging `Task/...`
 * (which only exists on task items, not plain list items) lets cm-theme override that teal for
 * task content while leaving regular lists alone. Not a parser change (styleTags only), so it
 * MUST sit after GFM in the extensions array (it does — wibomd is spread after GFM)
 */
import { Tag, styleTags } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';

/** task-item tag — themed to normal text in cm-theme.ts (NOT the CAML blue/teal) */
export const taskTag: Tag = Tag.define();

export const TaskListStyle: MarkdownConfig = {
  props: [styleTags({ 'Task/...': taskTag })],
};
