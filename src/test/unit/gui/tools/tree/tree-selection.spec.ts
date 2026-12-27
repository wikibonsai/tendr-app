import { describe, it, expect } from 'vitest';
import { handleSelection, clearSelection, type SelectionState } from '$lib/gui/tools/tree/tree-selection';

const visible = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];

function state(selected: string[] = [], lastSelected: string | null = null): SelectionState {
  return { selected: new Set(selected), lastSelected };
}

// plain click

describe('plain click (no modifiers)', () => {

  it('selects a single item', () => {
    const result = handleSelection(state(), 'beta', visible, { shift: false, meta: false });
    expect(result.selected).toEqual(new Set(['beta']));
    expect(result.lastSelected).toBe('beta');
  });

  it('replaces existing selection', () => {
    const result = handleSelection(state(['alpha', 'gamma'], 'alpha'), 'delta', visible, { shift: false, meta: false });
    expect(result.selected).toEqual(new Set(['delta']));
    expect(result.lastSelected).toBe('delta');
  });

});

// cmd/ctrl click

describe('cmd/ctrl click (meta)', () => {

  it('adds to selection', () => {
    const result = handleSelection(state(['alpha'], 'alpha'), 'gamma', visible, { shift: false, meta: true });
    expect(result.selected).toEqual(new Set(['alpha', 'gamma']));
    expect(result.lastSelected).toBe('gamma');
  });

  it('removes from selection (toggle off)', () => {
    const result = handleSelection(state(['alpha', 'gamma'], 'alpha'), 'alpha', visible, { shift: false, meta: true });
    expect(result.selected).toEqual(new Set(['gamma']));
    expect(result.lastSelected).toBe('alpha');
  });

  it('works on empty selection', () => {
    const result = handleSelection(state(), 'beta', visible, { shift: false, meta: true });
    expect(result.selected).toEqual(new Set(['beta']));
  });

});

// shift click

describe('shift click (range)', () => {

  it('selects range from lastSelected to clicked', () => {
    const result = handleSelection(state(['alpha'], 'alpha'), 'delta', visible, { shift: true, meta: false });
    expect(result.selected).toEqual(new Set(['alpha', 'beta', 'gamma', 'delta']));
  });

  it('selects range in reverse direction', () => {
    const result = handleSelection(state(['delta'], 'delta'), 'beta', visible, { shift: true, meta: false });
    expect(result.selected).toEqual(new Set(['beta', 'gamma', 'delta']));
  });

  it('adds to existing selection', () => {
    const result = handleSelection(state(['alpha', 'epsilon'], 'alpha'), 'gamma', visible, { shift: true, meta: false });
    expect(result.selected).toEqual(new Set(['alpha', 'beta', 'gamma', 'epsilon']));
  });

  it('no-ops without lastSelected', () => {
    const initial = state();
    const result = handleSelection(initial, 'gamma', visible, { shift: true, meta: false });
    expect(result).toBe(initial); // same object, no change
  });

  it('preserves lastSelected', () => {
    const result = handleSelection(state(['alpha'], 'alpha'), 'gamma', visible, { shift: true, meta: false });
    expect(result.lastSelected).toBe('alpha');
  });

  it('handles single-item range', () => {
    const result = handleSelection(state(['beta'], 'beta'), 'beta', visible, { shift: true, meta: false });
    expect(result.selected).toEqual(new Set(['beta']));
  });

});

// clear

// modeless: selection is cleared on open-a-file / background-click
describe('clearSelection', () => {

  it('empties selection and resets the anchor', () => {
    const result = clearSelection();
    expect(result.selected).toEqual(new Set());
    expect(result.lastSelected).toBeNull();
  });

});
