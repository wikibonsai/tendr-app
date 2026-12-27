/**
 * #tag highlighting for the editor.
 *
 * WikiBonsai has no #tag *primitive* (the tag data model is deliberately deferred —
 * typed CAML attrs / wikilinks are the structured channel). This is VISUAL ONLY: a
 * decoration that colors `#tag` spans so they read distinctly. Indexing/grouping
 * live in the Tags view (gui/tools/tags/tag-index); both share the tag syntax below
 */

import { Decoration, ViewPlugin, MatchDecorator } from '@codemirror/view';
import type { DecorationSet, ViewUpdate, EditorView } from '@codemirror/view';
// THE tag-syntax definition — shared with the Tags view's index (markdown/tag-syntax)
// so the highlighter and the view can never disagree about what counts as a tag
import { TAG_RE } from '$lib/gui/markdown/tag-syntax';
const tagMark = Decoration.mark({ class: 'cm-hashtag' });

const tagMatcher = new MatchDecorator({
  regexp: TAG_RE,
  decorate: (add, _from, to, match) => {
    const tag: string = match[1];
    add(to - tag.length, to, tagMark);   // skip the leading boundary char, decorate just the #tag
  },
});

/** a `ViewPlugin` that keeps `#tag` decorations in sync with the visible document */
export const hashtagHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = tagMatcher.createDeco(view);
    }
    update(update: ViewUpdate): void {
      this.decorations = tagMatcher.updateDeco(update, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);
