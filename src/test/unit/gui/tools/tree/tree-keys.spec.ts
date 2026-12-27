import { describe, it, expect } from 'vitest';
import { getTreeActivateAction } from '$lib/gui/tools/tree/tree-keys';

describe('getTreeActivateAction — shared tree activation semantics', () => {

  it('Enter → rename (edit the name)', () => {
    expect(getTreeActivateAction('Enter', { shift: false, isContainer: false })).toEqual({ type: 'rename' });
  });

  it('F2 → rename', () => {
    expect(getTreeActivateAction('F2', { shift: false, isContainer: false })).toEqual({ type: 'rename' });
  });

  it('Space → open (plain)', () => {
    expect(getTreeActivateAction(' ', { shift: false, isContainer: false })).toEqual({ type: 'open', newTab: false });
  });

  it('Shift+Space → open in a new tab', () => {
    expect(getTreeActivateAction(' ', { shift: true, isContainer: false })).toEqual({ type: 'open', newTab: true });
  });

  it('Space on a container (folder) → toggle collapse, never open', () => {
    expect(getTreeActivateAction(' ', { shift: false, isContainer: true })).toEqual({ type: 'toggle' });
    // a folder has nothing to open in a new tab, so Shift is irrelevant
    expect(getTreeActivateAction(' ', { shift: true, isContainer: true })).toEqual({ type: 'toggle' });
  });

  it('navigation and other keys → null (handled per-tree)', () => {
    expect(getTreeActivateAction('ArrowDown', { shift: false, isContainer: false })).toBeNull();
    expect(getTreeActivateAction('a', { shift: false, isContainer: false })).toBeNull();
  });

});
