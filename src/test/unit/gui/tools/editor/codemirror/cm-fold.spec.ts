import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, foldable } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { listItemFoldRange, folding } from '$lib/gui/tools/editor/codemirror/cm-fold';

/**
 * markdown state with the fold sources installed and the tree fully parsed
 * (no view in tests, so force the parse the fold service will read).
 * ensureSyntaxTree's budget is wall-clock — under full-suite worker
 * contention a single call can return null (an in-suite-only flake);
 * retry until the parse completes and fail LOUDLY if it never does
 */
function mdState(doc: string): EditorState {
  const s: EditorState = EditorState.create({
    doc,
    extensions: [markdown({ extensions: [GFM] }), folding()],
  });
  for (let i = 0; i < 20; i++) {
    if (ensureSyntaxTree(s, s.doc.length, 5000) !== null) { return s; }
  }
  throw new Error('markdown parse did not complete — cannot test folding');
}

/** fold range for the 1-based line `n`, via the full fold pipeline */
function foldAtLine(s: EditorState, n: number): { from: number, to: number } | null {
  const line = s.doc.line(n);
  return foldable(s, line.from, line.to);
}

describe('cm-fold: listItemFoldRange', () => {

  it('list item with nested children folds from end of its first line to end of its subtree', () => {
    const s = mdState(
      '- [[child1]]\n'
      + '  - [[grandchild1]]\n'
      + '  - [[grandchild2]]\n'
      + '- [[child2]]\n',
    );
    const range = foldAtLine(s, 1);
    // folds the two grandchild lines, NOT the sibling `- [[child2]]`
    expect(range).toEqual({ from: s.doc.line(1).to, to: s.doc.line(3).to });
  });

  it('leaf list item (no nested lines) is not foldable', () => {
    const s = mdState(
      '- [[child1]]\n'
    + '- [[child2]]\n',
    );
    expect(foldAtLine(s, 1)).toBeNull();
    expect(foldAtLine(s, 2)).toBeNull();
  });

  it('nested items fold independently of their parents', () => {
    const s = mdState(
      '- [[a]]\n'
      + '  - [[b]]\n'
      + '    - [[c]]\n'
      + '    - [[d]]\n',
    );
    // line 2's item folds just its own children
    expect(foldAtLine(s, 2)).toEqual({ from: s.doc.line(2).to, to: s.doc.line(4).to });
    // line 1's item folds everything beneath it
    expect(foldAtLine(s, 1)).toEqual({ from: s.doc.line(1).to, to: s.doc.line(4).to });
  });

  it('fold stops at the end of the list — following paragraphs stay out', () => {
    const s = mdState(
      '- [[a]]\n'
      + '  - [[b]]\n'
      + '\n'
      + 'a paragraph after the list\n',
    );
    const range = foldAtLine(s, 1);
    expect(range).not.toBeNull();
    // must not swallow the paragraph
    expect(range!.to).toBeLessThanOrEqual(s.doc.line(2).to);
  });

  it('ordered lists fold too', () => {
    const s = mdState(
      '1. first\n'
      + '   1. sub\n'
      + '2. second\n',
    );
    expect(foldAtLine(s, 1)).toEqual({ from: s.doc.line(1).to, to: s.doc.line(2).to });
  });

  it('non-list lines yield null from the list fold source', () => {
    const s = mdState(
      'just a paragraph\n'
    + 'another line\n',
    );
    const line = s.doc.line(1);
    expect(listItemFoldRange(s, line.from, line.to)).toBeNull();
  });

  it('heading sections remain foldable (lang-markdown built-in rides along)', () => {
    const s = mdState(
      '# heading\n'
      + 'body line\n'
      + '\n'
      + '- item\n',
    );
    const range = foldAtLine(s, 1);
    expect(range).not.toBeNull();
    expect(range!.from).toBe(s.doc.line(1).to);
    // section folds to the end of its last content line (`- item`)
    expect(range!.to).toBe(s.doc.line(4).to);
  });

});
