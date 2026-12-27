/**
 * an open doc lives as long as a tab can show it. The multiplex store releases a doc once no
 * tab shows it and the reopen buffer no longer holds it, so no close path prunes on its own.
 * Real documents store, multiplex store and layout file (editor-rig); the closes run as the
 * tab's ✕ and Close View run them after their guards, and a restart loads as the session does
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';

const SEED: Record<string, string> = {
  '/vault/a.md': 'a\n',
  '/vault/b.md': 'b\n',
};

/** the tab's ✕ once its guard has passed: the tab leaves its pane, with no prune of its own */
function closeTab(r: EditorRig, id: string): void {
  const pane: MultiplexNode = r.multiplex.findNodeWithItem(id) as MultiplexNode;
  r.multiplex.rmItem(pane.id, id);
}

/** the paths of the docs in the snapshot the window close writes to .tendr/documents.json */
async function persistedPaths(r: EditorRig): Promise<string[]> {
  await r.documents.persist(CONFIG);
  const snapshot: Record<string, MkdnDoc> = JSON.parse(r.files.get(`${CONFIG}/documents.json`) as string);
  return Object.values(snapshot).map((d: MkdnDoc): string => d.path);
}

describe('an open doc lives as long as a tab can show it', () => {

  // happy path

  it('happy path: a closed tab keeps its doc, so reopening it shows the same note', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const id: string = r.open('/vault/a.md');
    closeTab(r, id);
    expect(r.doc(id)?.path).toBe('/vault/a.md');
    r.multiplex.reopenLastClosed();
    expect(r.paneOf('/vault/a.md')).not.toBeNull();
  });

  it('happy path: closing a pane lets go of its tabs\' docs', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const pane: MultiplexNode = r.main().children[0];
    r.focusPane(pane.id);
    await r.navigate.openFilePath('/vault/a.md');
    await r.navigate.openFilePath('/vault/b.md', undefined, { newTab: true });
    r.multiplex.rmNode(pane.id);
    expect(Object.keys(get(r.documents))).toEqual([]);
  });

  // edge case

  it('edge case: the tab closed 21 closes ago leaves the reopen buffer, and its doc leaves the snapshot', async () => {
    const seed: Record<string, string> = {};
    for (let i = 0; i < 21; i++) seed[`/vault/n${i}.md`] = `n${i}\n`;
    const r: EditorRig = await editorRig({ seed });
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push(r.open(`/vault/n${i}.md`));
    for (const id of ids) closeTab(r, id);
    expect(r.doc(ids[0])).toBeUndefined();
    expect(r.doc(ids[1])?.path).toBe('/vault/n1.md');
    const paths: string[] = await persistedPaths(r);
    expect(paths).not.toContain('/vault/n0.md');
    expect(paths).toContain('/vault/n1.md');
  });

  it('edge case: after a restart only the docs of the tabs still open come back', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    const kept: string = r.open('/vault/a.md');
    const closed: string = r.open('/vault/b.md');
    closeTab(r, closed);
    await r.documents.persist(CONFIG);
    await r.layout.save();
    const next: EditorRig = await editorRig({ over: r });
    await next.documents.hydrate(CONFIG);
    await next.layout.load();
    expect(Object.keys(get(next.documents))).toEqual([kept]);
  });

  // warning

  it('warning: a doc with unsaved edits stays though no tab shows it, so its edits are never dropped unasked', async () => {
    const r: EditorRig = await editorRig({ seed: SEED });
    r.setAutoSave(false);
    const id: string = r.open('/vault/a.md');
    r.documents.updateMkdn(id, 'a edited\n');
    r.multiplex.rmNode(r.multiplex.findNodeWithItem(id)?.id as string);
    expect(r.doc(id)?.mkdn).toBe('a edited\n');
  });

});
