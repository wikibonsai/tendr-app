/**
 * tests for the markdown auto-close enclosure set.
 *
 * `closeBrackets()` resolves its pair set from the `closeBrackets` language-data facet;
 * `insertBracket(state, ch)` is the pure function it uses (returns a Transaction that
 * inserts the pair, or null when `ch` isn't a configured enclosure). We assert the set by
 * driving `insertBracket` directly — no view/DOM needed
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { insertBracket } from '@codemirror/autocomplete';
import { markdownEnclosureData, MARKDOWN_ENCLOSURES } from '$lib/gui/tools/editor/codemirror/cm-close-brackets';

/** a markdown state WITH our enclosure config, cursor at end of `doc` */
function mdState(doc: string): EditorState {
  const md = markdown();
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [md, markdownEnclosureData(md.language)],
  });
}

/** a markdown state WITHOUT our config (stock lang-markdown → CodeMirror defaults) */
function mdStateDefault(doc: string): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [markdown()],
  });
}

/** resulting doc + cursor after typing `ch`, or null if `ch` didn't auto-pair */
function typeEnclosure(state: EditorState, ch: string): { doc: string; cursor: number } | null {
  const tr = insertBracket(state, ch);
  if (!tr) return null;
  return { doc: tr.state.doc.toString(), cursor: tr.state.selection.main.head };
}

describe('markdown close-enclosures', () => {

  it('auto-closes the backtick (the addition over CodeMirror defaults)', () => {
    const res = typeEnclosure(mdState(''), '`');
    expect(res).not.toBeNull();
    expect(res!.doc).toBe('``');       // opening + auto-inserted closing
    expect(res!.cursor).toBe(1);       // cursor sits between the pair
  });

  it('backtick does NOT auto-close with stock lang-markdown (proves the default omits it)', () => {
    const res = typeEnclosure(mdStateDefault(''), '`');
    expect(res).toBeNull();
  });

  it.each(['(', '[', '{', '"', '\''])('still auto-closes the standard enclosure %s', (open) => {
    const res = typeEnclosure(mdState(''), open);
    expect(res).not.toBeNull();
    expect(res!.doc.length).toBe(2);   // open + close
    expect(res!.cursor).toBe(1);
  });

  it('exposes exactly the intended enclosure set', () => {
    expect([...MARKDOWN_ENCLOSURES]).toEqual(['(', '[', '{', '\'', '"', '`']);
  });

});
