/**
 * reconfiguredState — an in-place editor rebuild must keep the caret where the
 * reader left it, NOT reset to pos 0 (which parks it on the frontmatter and keeps
 * the yaml raw in live mode until a click)
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { reconfiguredState } from '$lib/gui/tools/editor/codemirror/cm-reconfigure';

// caret 20 is inside "body text"
const FM_DOC = '---\n'
             + 'title: x\n'
             + '---\n'
             + '\n'
             + 'body text here';

describe('reconfiguredState', () => {

  it('preserves the caret across a rebuild (not reset to 0)', () => {
    const prev = EditorState.create({ doc: FM_DOC, selection: { anchor: 20 } });
    const next = reconfiguredState(prev, []);
    expect(next.selection.main.head).toBe(20);
    expect(next.doc.toString()).toBe(FM_DOC);
  });

  it('preserves a non-empty selection range', () => {
    const prev = EditorState.create({ doc: 'hello world', selection: { anchor: 2, head: 7 } });
    const next = reconfiguredState(prev, []);
    expect(next.selection.main.anchor).toBe(2);
    expect(next.selection.main.head).toBe(7);
  });

});
