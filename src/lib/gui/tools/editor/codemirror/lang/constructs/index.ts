/**
 * the WikiBonsai-owned @lezer/markdown extensions — editor-side parity with the markdown-it preview
 * plugins (highlights / math / callouts / criticmarkup). Each is a small
 * MarkdownConfig; the bundle plugs into markdown({ extensions: [...] }) alongside GFM + wikirefs
 * + caml. Callouts + CriticMarkup emit per-variant nodes so the editor colors them by meaning
 */
import type { MarkdownExtension } from '@lezer/markdown';
import { Highlight, highlightTag } from './highlight';
import { Math, mathTag } from './math';
import { Callout, calloutTags } from './callout';
import { CriticMarkup, criticTags } from './criticmarkup';
import { TaskListStyle, taskTag } from './tasklist';

export { Highlight, highlightTag } from './highlight';
export { Math, mathTag } from './math';
export { Callout, calloutTags } from './callout';
export { CriticMarkup, criticTags } from './criticmarkup';
export { TaskListStyle, taskTag } from './tasklist';

/**
 * all WikiBonsai markdown extensions as one @lezer/markdown extension bundle. TaskListStyle rides
 * after GFM (which defines TaskMarker) so its re-tag wins
 */
export const wibomdExtensions: MarkdownExtension[] = [Highlight, Math, Callout, CriticMarkup, TaskListStyle];

/** the custom highlight tags these extensions introduce (for cm-theme.ts) */
export const wibomdTags = { highlightTag, mathTag, calloutTags, criticTags, taskTag };
