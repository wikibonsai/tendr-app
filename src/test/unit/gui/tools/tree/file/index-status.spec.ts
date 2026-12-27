import { describe, it, expect } from 'vitest';

import { indexStatusView, duplicateUris } from '$lib/gui/tools/tree/file/index-status';

// the render decision behind FileTreeStatus.svelte (the file tree's index badge and its
// popover): a refused index counts the files that share a filename and lists each shared
// filename with its paths; a failed build is one error with its own message; a clean index
// shows nothing.

const ROOT: string = '/vault';
const DUP_A = { filename: 'dup', uris: ['/vault/a/dup.md', '/vault/b/dup.md'] };
const DUP_B = { filename: 'img.png', uris: ['/vault/x/img.png', '/vault/y/img.png'] };

describe('indexStatusView', () => {

  it('a clean index shows nothing', () => {
    expect(indexStatusView(null, [], ROOT)).toBeNull();
  });

  it('a duplicate counts its files, says so in the label, and lists its filename with each path, vault-relative', () => {
    expect(indexStatusView('duplicate filenames: ...', [DUP_A], ROOT)).toEqual({
      count: 2,
      label: '2 files share a filename: open the index log',
      intro: 'duplicate filenames: links find notes by filename, so each filename must be unique:',
      duplicates: [{
        filename: 'dup',
        paths: [{ uri: '/vault/a/dup.md', label: 'a/dup.md' }, { uri: '/vault/b/dup.md', label: 'b/dup.md' }],
      }],
      outro: 'rename or delete one of the copies to fix it',
      detail: '',
    });
  });

  it('several duplicates count every file and list in order', () => {
    expect(indexStatusView('duplicate filenames: ...', [DUP_A, DUP_B], ROOT)).toEqual({
      count: 4,
      label: '4 files share a filename: open the index log',
      intro: 'duplicate filenames: links find notes by filename, so each filename must be unique:',
      duplicates: [
        { filename: 'dup', paths: [{ uri: '/vault/a/dup.md', label: 'a/dup.md' }, { uri: '/vault/b/dup.md', label: 'b/dup.md' }] },
        { filename: 'img.png', paths: [{ uri: '/vault/x/img.png', label: 'x/img.png' }, { uri: '/vault/y/img.png', label: 'y/img.png' }] },
      ],
      outro: 'rename or delete one of the copies to fix it',
      detail: '',
    });
  });

  // edge

  it('a path outside the root keeps its full uri', () => {
    expect(indexStatusView('duplicate filenames: ...', [{ filename: 'dup', uris: ['/elsewhere/dup.md', '/vault/dup.md'] }], ROOT)?.duplicates).toEqual([{
      filename: 'dup',
      paths: [{ uri: '/elsewhere/dup.md', label: '/elsewhere/dup.md' }, { uri: '/vault/dup.md', label: 'dup.md' }],
    }]);
  });

  it('a root with a trailing slash strips the same prefix', () => {
    expect(indexStatusView('duplicate filenames: ...', [DUP_A], '/vault/')?.duplicates[0].paths.map((p) => p.label)).toEqual(['a/dup.md', 'b/dup.md']);
  });

  // error

  it('a failed build is one error with its own message and no count', () => {
    expect(indexStatusView('scan failed: parse down', [], ROOT)).toEqual({
      count: null,
      label: 'the index build failed: open the index log',
      intro: '',
      duplicates: [],
      outro: '',
      detail: 'scan failed: parse down',
    });
  });

});

describe('duplicateUris', () => {

  it('every copy of every shared filename', () => {
    expect(duplicateUris([DUP_A, DUP_B])).toEqual(new Set([...DUP_A.uris, ...DUP_B.uris]));
  });

  it('no duplicates, no uris', () => {
    expect(duplicateUris([])).toEqual(new Set());
  });

});
