import { describe, it, expect } from 'vitest';
import { getKeyAction } from '$lib/gui/tools/tree/file/keys';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

const nodes: FileSystemNode[] = [
  { path: '/vault/docs', name: 'docs', type: 'folder', expanded: true, children: [] },
  { path: '/vault/docs/readme.md', name: 'readme.md', type: 'file' },
  { path: '/vault/notes.md', name: 'notes.md', type: 'file' },
];

describe('ArrowDown', () => {

  it('moves to next item', () => {
    const action = getKeyAction('ArrowDown', 0, nodes, '/vault');
    expect(action).toEqual({ type: 'moveFocus', path: '/vault/docs/readme.md', name: 'readme.md', nodeType: 'file' });
  });

  it('moves to first item when nothing focused', () => {
    const action = getKeyAction('ArrowDown', -1, nodes, '/vault');
    expect(action).toEqual({ type: 'moveFocus', path: '/vault/docs', name: 'docs', nodeType: 'folder' });
  });

  it('returns null at end of list', () => {
    expect(getKeyAction('ArrowDown', 2, nodes, '/vault')).toBeNull();
  });

});

describe('ArrowUp', () => {

  it('moves to previous item', () => {
    const action = getKeyAction('ArrowUp', 2, nodes, '/vault');
    expect(action).toEqual({ type: 'moveFocus', path: '/vault/docs/readme.md', name: 'readme.md', nodeType: 'file' });
  });

  it('returns null at start of list', () => {
    expect(getKeyAction('ArrowUp', 0, nodes, '/vault')).toBeNull();
  });

});

describe('ArrowRight', () => {

  it('expands a folder', () => {
    const action = getKeyAction('ArrowRight', 0, nodes, '/vault');
    expect(action).toEqual({ type: 'expand', path: '/vault/docs' });
  });

  it('returns null for file', () => {
    expect(getKeyAction('ArrowRight', 1, nodes, '/vault')).toBeNull();
  });

});

describe('ArrowLeft', () => {

  it('collapses a folder', () => {
    const action = getKeyAction('ArrowLeft', 0, nodes, '/vault');
    expect(action).toEqual({ type: 'collapse', path: '/vault/docs' });
  });

  it('moves to parent for a file', () => {
    const action = getKeyAction('ArrowLeft', 1, nodes, '/vault');
    expect(action).toEqual({ type: 'moveFocus', path: '/vault/docs', name: 'docs', nodeType: 'folder' });
  });

});

// RULED 2026-09-05 (reverses the 2026-08-28 Enter-opens ruling): in cursor mode,
// Enter/F2 EDIT THE NAME (rename); Space opens the file (Shift+Space -> new tab),
// mirroring the wikiref open convention (plain open, modifier -> new tab). Folders:
// Enter renames, Space toggles.
describe('Enter/F2 rename; Space opens (Shift+Space -> new tab)', () => {

  it('Enter renames the focused file', () => {
    expect(getKeyAction('Enter', 1, nodes, '/vault')).toEqual({ type: 'rename' });
  });

  it('Enter renames the focused folder', () => {
    expect(getKeyAction('Enter', 0, nodes, '/vault')).toEqual({ type: 'rename' });
  });

  it('F2 renames files AND folders (shift or not)', () => {
    expect(getKeyAction('F2', 1, nodes, '/vault')).toEqual({ type: 'rename' });
    expect(getKeyAction('F2', 0, nodes, '/vault')).toEqual({ type: 'rename' });
    expect(getKeyAction('F2', 1, nodes, '/vault', true)).toEqual({ type: 'rename' });
  });

  it('Space opens the focused file', () => {
    expect(getKeyAction(' ', 1, nodes, '/vault')).toEqual({
      type: 'open', path: '/vault/docs/readme.md', name: 'readme.md', newTab: false,
    });
  });

  it('Shift+Space opens the focused file in a NEW tab', () => {
    expect(getKeyAction(' ', 1, nodes, '/vault', true)).toEqual({
      type: 'open', path: '/vault/docs/readme.md', name: 'readme.md', newTab: true,
    });
  });

  it('Space toggles the focused folder', () => {
    expect(getKeyAction(' ', 0, nodes, '/vault')).toEqual({
      type: 'toggleFolder', path: '/vault/docs',
    });
  });

  it('returns null when nothing focused', () => {
    expect(getKeyAction('Enter', -1, nodes, '/vault')).toBeNull();
    expect(getKeyAction('F2', -1, nodes, '/vault')).toBeNull();
    expect(getKeyAction(' ', -1, nodes, '/vault')).toBeNull();
  });

});

describe('Escape', () => {

  it('returns cancelMove', () => {
    expect(getKeyAction('Escape', 0, nodes, '/vault')).toEqual({ type: 'cancelMove' });
  });

});

describe('unknown key', () => {

  it('returns null', () => {
    expect(getKeyAction('a', 0, nodes, '/vault')).toBeNull();
  });

});
