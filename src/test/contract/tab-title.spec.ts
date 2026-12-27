/**
 * a tab shows its file's name, extension and all, wherever the file goes. The file tree
 * moves and renames through synth's move command, and each open doc follows its file. Real
 * documents store, multiplex store and synth over an in-mem vault (editor-rig); the tab's
 * title is its doc's filename, as the pane's toolbar shows it
 */
import { describe, it, expect } from 'vitest';

import { editorRig } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';

describe('a tab keeps its file\'s full name when the file moves', () => {

  // happy path

  it('happy path: a note moved into a folder keeps .md in its tab title', async () => {
    const r: EditorRig = await editorRig({ seed: { '/vault/move-me-note.md': 'm\n', '/vault/dest/other.md': 'o\n' } });
    const id: string = r.open('/vault/move-me-note.md');
    await r.synth.cmd.move('/vault/move-me-note.md', '/vault/dest/move-me-note.md');
    expect(r.doc(id)).toMatchObject({ path: '/vault/dest/move-me-note.md', filename: 'move-me-note.md' });
  });

  it('happy path: a renamed folder keeps .md in the tab titles of the notes under it', async () => {
    const r: EditorRig = await editorRig({
      seed: { '/vault/rename-me-folder/rename-me-folder-note.md': 'n\n', '/vault/rename-me-folder/deep/b.md': 'b\n' },
    });
    const note: string = r.open('/vault/rename-me-folder/rename-me-folder-note.md');
    const deep: string = r.open('/vault/rename-me-folder/deep/b.md');
    await r.synth.cmd.move('/vault/rename-me-folder', '/vault/renamed-folder');
    expect(r.doc(note)).toMatchObject({ path: '/vault/renamed-folder/rename-me-folder-note.md', filename: 'rename-me-folder-note.md' });
    expect(r.doc(deep)).toMatchObject({ path: '/vault/renamed-folder/deep/b.md', filename: 'b.md' });
  });

  // edge case

  it('edge case: a renamed note\'s tab shows the new name with .md', async () => {
    const r: EditorRig = await editorRig({ seed: { '/vault/a.md': 'a\n' } });
    const id: string = r.open('/vault/a.md');
    await r.synth.cmd.move('/vault/a.md', '/vault/b.md');
    expect(r.doc(id)).toMatchObject({ path: '/vault/b.md', filename: 'b.md' });
  });

  it('edge case: a moved image keeps its full name in its tab title', async () => {
    const r: EditorRig = await editorRig({ seed: { '/vault/pic.png': 'png\n' } });
    const id: string = r.open('/vault/pic.png');
    await r.synth.cmd.move('/vault/pic.png', '/vault/media/pic.png');
    expect(r.doc(id)).toMatchObject({ path: '/vault/media/pic.png', filename: 'pic.png' });
  });

});
