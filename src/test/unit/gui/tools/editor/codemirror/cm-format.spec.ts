/**
 * tests for formatting-hotkey toggles (⌘B / ⌘I / ⌘E).
 *
 * A toggle either WRAPS the selection in the marker or, if the selection is
 * already wrapped by it, STRIPS the marker — Obsidian's ⌘B behavior. On a bare
 * cursor it inserts an empty pair and drops the caret inside. Pure state
 * transform, asserted headless
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { toggleMarkerTransaction, emphasisMarkers } from '$lib/gui/tools/editor/codemirror/cm-format';

function toggle(
  doc: string,
  anchor: number,
  head: number,
  marker: string,
): { doc: string; from: number; to: number } {
  const state = EditorState.create({ doc, selection: { anchor, head } });
  const next = state.update(toggleMarkerTransaction(state, marker)).state;
  const main = next.selection.main;
  return { doc: next.doc.toString(), from: main.from, to: main.to };
}

describe('cm-format', () => {

  describe('toggleMarkerTransaction; wraps a selection', () => {

    it('bold (**) wraps and keeps the inner text selected', () => {
      const r = toggle('hello world', 0, 5, '**');
      expect(r.doc).toBe('**hello** world');
      expect([r.from, r.to]).toEqual([2, 7]);
    });

    it('italic (*) wraps a mid-string selection', () => {
      const r = toggle('a bee c', 2, 5, '*');
      expect(r.doc).toBe('a *bee* c');
      expect([r.from, r.to]).toEqual([3, 6]);
    });

    it('inline code (`) wraps', () => {
      const r = toggle('run x', 4, 5, '`');
      expect(r.doc).toBe('run `x`');
      expect([r.from, r.to]).toEqual([5, 6]);
    });

  });

  describe('toggleMarkerTransaction; strips when already wrapped', () => {

    it('un-bolds a selection surrounded by the marker', () => {
      // '**hello**' with 'hello' (inner) selected -> strip
      const r = toggle('**hello**', 2, 7, '**');
      expect(r.doc).toBe('hello');
      expect([r.from, r.to]).toEqual([0, 5]);
    });

    it('round-trips: wrap then toggle again removes it', () => {
      const s0 = EditorState.create({ doc: 'hi', selection: { anchor: 0, head: 2 } });
      const s1 = s0.update(toggleMarkerTransaction(s0, '**')).state;
      expect(s1.doc.toString()).toBe('**hi**');
      const s2 = s1.update(toggleMarkerTransaction(s1, '**')).state;
      expect(s2.doc.toString()).toBe('hi');
      expect([s2.selection.main.from, s2.selection.main.to]).toEqual([0, 2]);
    });

    it('does NOT strip when only one side carries the marker', () => {
      const r = toggle('**hi', 2, 4, '**');   // marker before but not after
      expect(r.doc).toBe('****hi**');          // wraps instead of stripping
    });

  });

  describe('toggleMarkerTransaction; bare cursor', () => {

    it('inserts an empty pair with the caret between', () => {
      const r = toggle('', 0, 0, '**');
      expect(r.doc).toBe('****');
      expect([r.from, r.to]).toEqual([2, 2]);
    });

  });

  describe('emphasisMarkers; independent bold + italic styles', () => {

    it('both asterisks', () => {
      expect(emphasisMarkers('star', 'star')).toEqual({ bold: '**', italic: '*' });
    });

    it('both underscores', () => {
      expect(emphasisMarkers('underscore', 'underscore')).toEqual({ bold: '__', italic: '_' });
    });

    it('mixed: asterisk bold, underscore italic', () => {
      expect(emphasisMarkers('star', 'underscore')).toEqual({ bold: '**', italic: '_' });
    });

    it('mixed: underscore bold, asterisk italic', () => {
      expect(emphasisMarkers('underscore', 'star')).toEqual({ bold: '__', italic: '*' });
    });

  });

});
