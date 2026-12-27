/**
 * toggleMarkerCommand + formatKeymap — the view-command layer over the pure
 * toggleMarkerTransaction (covered in cm-format.spec.ts). Locks: the command
 * dispatches the toggle against a real view (wrap AND strip), always claims the
 * key (returns true), and the keymap binds ⌘B/⌘I/⌘E to the style-configured
 * markers with preventDefault. No failure tier: the command has no error branch
 * (it unconditionally dispatches and returns true)
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState, type Transaction } from '@codemirror/state';
import { EditorView, type KeyBinding } from '@codemirror/view';
import { toggleMarkerCommand, formatKeymap } from '$lib/gui/tools/editor/codemirror/cm-format';

let view: EditorView | null = null;
let transactions: Transaction[] = [];

function mount(doc: string, anchor: number, head: number): EditorView {
  transactions = [];
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [EditorView.updateListener.of((u) => { transactions.push(...u.transactions); })],
    }),
  });
  return view;
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('toggleMarkerCommand', () => {

  it('wraps the selection and returns true (claims the key)', () => {
    const v = mount('hello world', 0, 5);
    expect(toggleMarkerCommand('**')(v)).toBe(true);
    expect(v.state.doc.toString()).toBe('**hello** world');
    expect([v.state.selection.main.from, v.state.selection.main.to]).toEqual([2, 7]);
    expect(transactions.some((t) => t.isUserEvent('input'))).toBe(true);
  });

  it('strips on a second invocation (toggle round-trip through the view)', () => {
    const v = mount('hi', 0, 2);
    toggleMarkerCommand('**')(v);
    expect(v.state.doc.toString()).toBe('**hi**');
    toggleMarkerCommand('**')(v);
    expect(v.state.doc.toString()).toBe('hi');
    expect([v.state.selection.main.from, v.state.selection.main.to]).toEqual([0, 2]);
  });

  it('bare cursor drops an empty pair with the caret inside', () => {
    const v = mount('ab', 1, 1);
    expect(toggleMarkerCommand('`')(v)).toBe(true);
    expect(v.state.doc.toString()).toBe('a``b');
    expect(v.state.selection.main.head).toBe(2);
  });

});

describe('formatKeymap', () => {

  function binding(bindings: KeyBinding[], key: string): KeyBinding {
    const b = bindings.find((kb) => kb.key === key);
    expect(b).toBeDefined();
    return b!;
  }

  it('binds Mod-b / Mod-i / Mod-e, all with preventDefault', () => {
    const km = formatKeymap();
    expect(km.map((b) => b.key)).toEqual(['Mod-b', 'Mod-i', 'Mod-e']);
    expect(km.every((b) => b.preventDefault === true)).toBe(true);
  });

  it('defaults to star markers: ⌘B → **, ⌘I → *', () => {
    const km = formatKeymap();
    let v = mount('hi', 0, 2);
    binding(km, 'Mod-b').run!(v);
    expect(v.state.doc.toString()).toBe('**hi**');
    v.destroy();
    v = mount('hi', 0, 2);
    binding(km, 'Mod-i').run!(v);
    expect(v.state.doc.toString()).toBe('*hi*');
  });

  it('underscore styles swap the bold/italic markers independently', () => {
    const km = formatKeymap('underscore', 'underscore');
    let v = mount('hi', 0, 2);
    binding(km, 'Mod-b').run!(v);
    expect(v.state.doc.toString()).toBe('__hi__');
    v.destroy();
    v = mount('hi', 0, 2);
    binding(km, 'Mod-i').run!(v);
    expect(v.state.doc.toString()).toBe('_hi_');
  });

  it('⌘E is always a backtick regardless of styles', () => {
    const km = formatKeymap('underscore', 'underscore');
    const v = mount('x', 0, 1);
    binding(km, 'Mod-e').run!(v);
    expect(v.state.doc.toString()).toBe('`x`');
  });

});
