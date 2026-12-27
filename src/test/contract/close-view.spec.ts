/**
 * closing a pane keeps the main area usable: a note opened from the file tree (openFilePath)
 * or the palette (openByFilename) lands in a main pane afterwards, and the layout the app saves
 * after the close loads into one that opens notes.
 *
 * The rig (fixtures/editor-rig.ts) is the real multiplex store, documents store and navigate
 * over the in-mem vault, with the layout persisted through the workspace's multiplex.json storage
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';

const SEED: Record<string, string> = {
  '/vault/a.md': '# a\n',
  '/vault/b.md': '# b\n',
  '/vault/c.md': '# c\n',
};

/** the pane menu's Close View on `nodeId` */
function closeView(r: EditorRig, nodeId: string): void {
  r.multiplex.rmNode(nodeId);
}

/** the layout file the app wrote with no pane under the main column */
async function withoutMainPane(r: EditorRig): Promise<EditorRig> {
  const snap: { root: any; items: any[]; contextSplit: boolean; contextWebSplit: boolean; tagsSeeded: boolean } = r.multiplex.snapshotLayout();
  snap.root.children[1].children = [];
  r.files.set(`${CONFIG}/multiplex.json`, JSON.stringify(snap));
  const next: EditorRig = await editorRig({ over: r });
  await next.layout.load();
  return next;
}

// ================================================================== the only main pane

describe('Close View on the only main pane', () => {

  it('happy path: a note opened from the file tree afterwards lands in a main pane', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    closeView(r, pane.id);
    await r.navigate.openFilePath('/vault/b.md');
    expect(r.paneOf('/vault/b.md')).not.toBeNull();
    expect(r.told).toEqual([]);
  });

  it('happy path: a note opened from the palette afterwards lands in a main pane', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    closeView(r, pane.id);
    await r.navigate.openByFilename('b');
    expect(r.paneOf('/vault/b.md')).not.toBeNull();
    expect(r.told).toEqual([]);
  });

  it('happy path: the main column keeps one pane, emptied of its tabs', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    closeView(r, pane.id);
    expect(r.main().children).toHaveLength(1);
    expect(r.main().children[0].itemIds).toEqual([]);
    expect(r.main().children[0].activeItemId).toBeNull();
  });

  it('happy path: the closed tabs leave the layout, so their docs are released', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    await r.navigate.openFilePath('/vault/b.md', undefined, { newTab: true });
    closeView(r, pane.id);
    expect(Object.keys(get(r.documents))).toEqual([]);
  });

  it('happy path: the layout saved after the close loads into one that opens a note', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    closeView(r, pane.id);
    await r.layout.save();
    const next: EditorRig = await editorRig({ over: r });
    await next.layout.load();
    await next.navigate.openFilePath('/vault/b.md');
    expect(next.paneOf('/vault/b.md')).not.toBeNull();
    expect(next.told).toEqual([]);
  });

});

// ================================================================== one of several main panes

describe('Close View on the focused one of two main panes', () => {

  it('edge case: a note opened afterwards lands in the pane that is left', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const first: MultiplexNode = r.main().children[0];
    const second: string = r.multiplex.splitNode(first.id, 'vertical') as string;
    r.focusPane(second);
    await r.navigate.openFilePath('/vault/a.md');
    closeView(r, second);
    await r.navigate.openFilePath('/vault/b.md');
    expect(r.paneOf('/vault/b.md')?.id).toBe(first.id);
    expect(r.told).toEqual([]);
  });

  it('edge case: the split collapses into the pane that is left', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const first: MultiplexNode = r.main().children[0];
    const second: string = r.multiplex.splitNode(first.id, 'vertical') as string;
    closeView(r, second);
    expect(r.main().children).toHaveLength(1);
    expect(r.main().children[0].id).toBe(first.id);
  });

});

// ================================================================== a layout file with no main pane

describe('a multiplex.json whose main column holds no pane', () => {

  it('error: an open tells the user it has no pane to land in', async () => {
    const next: EditorRig = await withoutMainPane(await editorRig({ seed: SEED }));
    await next.navigate.openFilePath('/vault/a.md');
    expect(next.paneOf('/vault/a.md')).toBeNull();
    expect(next.told).toEqual(['Could not open "a.md"']);
  });

  it('error: a tool opened from the activity bar tells the user it has no pane to land in', async () => {
    const next: EditorRig = await withoutMainPane(await editorRig({ seed: SEED }));
    next.navigate.openViewInMain('Graph');
    expect(next.told).toEqual(['Could not open "Graph"']);
  });

});
