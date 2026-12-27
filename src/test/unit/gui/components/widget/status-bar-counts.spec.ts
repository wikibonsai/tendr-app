import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import WindowStatusBar from '$lib/gui/components/widget/WindowStatusBar.svelte';
import { CTX } from '$lib/gui/context';
import { createConfigSignals } from '$lib/gui/state/config';
import { createBusy } from '$lib/gui/state/busy';
import { clearedEditorStatus } from '$lib/gui/state';
import type { EditorStatus } from '$lib/gui/state';
import { rigFocusItem } from '../../fixtures/focus-item';

/**
 * the text stats: the line, word and char counts of the focused document, and the cursor
 * only while the focused tab's editor is the one reporting it
 */

let mounted: ReturnType<typeof mount> | null = null;

interface Rig {
  documents: Writable<Record<string, MkdnDoc>>;
  focusItemId: Writable<string>;
  editorStatus: Writable<EditorStatus>;
  /** the count chips' text, left to right */
  counts: () => string[];
  /** the cursor chip's text; null while it is hidden */
  cursor: () => string | null;
}

function note(path: string, mkdn: string): MkdnDoc {
  return { path, filename: path.slice(path.lastIndexOf('/') + 1), mkdn, isDirty: false, lastModified: 0, lastSaved: 0 };
}

function setup(docs: Record<string, MkdnDoc>, focused: string): Rig {
  const documents: Writable<Record<string, MkdnDoc>> = writable(docs);
  const focusItemId: Writable<string> = writable(focused);
  const editorStatus: Writable<EditorStatus> = writable(clearedEditorStatus());
  mounted = mount(WindowStatusBar, {
    target: document.body,
    context: new Map<string, unknown>([
      [CTX.VAULT_CONFIG, createConfigSignals()],
      [CTX.DOCUMENTS, documents],
      [CTX.SETTINGS, writable({ path: '/vault' })],
      [CTX.FOCUS_ITEM, rigFocusItem(focusItemId)],
      [CTX.SYNC_ERROR, writable(null)],
      [CTX.FILE_OP_BUSY, createBusy()],
      [CTX.EDITOR_STATUS, editorStatus],
    ]),
  });
  flushSync();
  return {
    documents,
    focusItemId,
    editorStatus,
    counts: (): string[] => Array.from(document.body.querySelectorAll<HTMLElement>('.count-stat')).map((el: HTMLElement): string => el.textContent ?? ''),
    cursor: (): string | null => document.body.querySelector<HTMLElement>('.cursor-stat')?.textContent ?? null,
  };
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
});

describe('WindowStatusBar: counts follow the focused document', () => {

  it('shows the focused document\'s line, word and char counts', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    expect(rig.counts()).toEqual(['2 lines', '3 words', '13 chars']);
  });

  it('switching to another document shows that document\'s counts', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree'), b: note('/vault/b.md', 'four') }, 'a');
    rig.focusItemId.set('b');
    flushSync();
    expect(rig.counts()).toEqual(['1 lines', '1 words', '4 chars']);
  });

  it('a new empty note shows its own counts', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    rig.documents.update((docs: Record<string, MkdnDoc>): Record<string, MkdnDoc> => ({ ...docs, n: note('/vault/new.md', '') }));
    rig.focusItemId.set('n');
    flushSync();
    expect(rig.counts()).toEqual(['1 lines', '0 words', '0 chars']);
  });

  it('an edit to the focused document updates its counts', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one') }, 'a');
    rig.documents.update((docs: Record<string, MkdnDoc>): Record<string, MkdnDoc> => ({ ...docs, a: note('/vault/a.md', 'one two\n\nthree  four ') }));
    flushSync();
    expect(rig.counts()).toEqual(['3 lines', '4 words', '21 chars']);
  });

  it('a whitespace-only note has lines and chars but no words', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', ' \n\n ') }, 'a');
    expect(rig.counts()).toEqual(['3 lines', '0 words', '4 chars']);
  });

  it('closing the last tab clears the counts', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    rig.focusItemId.set('');
    flushSync();
    expect(rig.counts()).toEqual([]);
  });

});

describe('WindowStatusBar: the cursor is the focused tab\'s', () => {

  it('shows the cursor the focused tab\'s editor reports', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    rig.editorStatus.set({ itemId: 'a', cursorLine: 2, cursorCol: 4, filename: 'a.md', filepath: '/vault/a.md', isDirty: false });
    flushSync();
    expect(rig.cursor()).toBe('Ln 2, Col 4');
  });

  it('hides the cursor another tab\'s editor reports', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree'), b: note('/vault/b.md', 'four') }, 'a');
    rig.editorStatus.set({ itemId: 'b', cursorLine: 1, cursorCol: 5, filename: 'b.md', filepath: '/vault/b.md', isDirty: false });
    flushSync();
    expect(rig.cursor()).toBeNull();
  });

  it('hides the cursor while no editor reports one', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    expect(rig.cursor()).toBeNull();
  });

  it('closing the last tab clears the cursor', () => {
    const rig: Rig = setup({ a: note('/vault/a.md', 'one two\nthree') }, 'a');
    rig.editorStatus.set({ itemId: 'a', cursorLine: 2, cursorCol: 4, filename: 'a.md', filepath: '/vault/a.md', isDirty: false });
    rig.focusItemId.set('');
    flushSync();
    expect(rig.cursor()).toBeNull();
  });

});
