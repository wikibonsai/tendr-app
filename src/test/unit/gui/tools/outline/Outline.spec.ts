/**
 * the outline's collapsed headings are kept per document and keyed by heading, so a collapse
 * stays on its heading when lines are added above it, and another document shown in the
 * same view starts from its own collapse state
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get, writable, type Writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import type { FocusItem } from '$lib/gui/state';
import Outline from '$lib/gui/tools/outline/Outline.svelte';
import { rigFocusItem } from '../../fixtures/focus-item';

const NOTE_A: string = '# Alpha\n'
                     + '\n'
                     + '## Alpha child\n';
const NOTE_B: string = '# Beta\n'
                     + '\n'
                     + '## Beta child\n';

function mkdnDoc(path: string, mkdn: string): MkdnDoc {
  return {
    path,
    filename: path.slice(path.lastIndexOf('/') + 1),
    mkdn,
    isDirty: false,
    lastModified: 0,
    lastSaved: 0,
  };
}

interface Mounted {
  target: HTMLElement;
  instance: Record<string, unknown>;
}

const mounted: Mounted[] = [];
const focusItemId: Writable<string> = writable('');
const focusItem: FocusItem = rigFocusItem(focusItemId);
let viewCounter: number = 0;

afterEach(() => {
  for (const m of mounted.splice(0)) {
    unmount(m.instance);
    m.target.remove();
  }
  focusItemId.set('');
});

function mountOutline(viewId: string, docs: Writable<Record<string, MkdnDoc>>): HTMLElement {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, unknown> = mount(Outline, {
    target,
    props: { activeItemId: viewId },
    context: new Map<string, unknown>([[CTX.DOCUMENTS, docs], [CTX.FOCUS_ITEM, focusItem], [CTX.NAVIGATE, { requestJump: (): void => {} }]]),
  });
  mounted.push({ target, instance });
  flushSync();
  return target;
}

function unmountLast(): void {
  const m: Mounted | undefined = mounted.pop();
  if (m) {
    unmount(m.instance);
    m.target.remove();
  }
}

async function focusDoc(itemId: string): Promise<void> {
  focusItemId.set(itemId);
  await vi.waitFor((): void => {
    expect(get(focusItem.deferredFocusItemId)).toBe(itemId);
  });
  flushSync();
}

function headingTexts(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll('.heading-btn')).map((b: Element): string => (b.textContent ?? '').trim());
}

function caretOf(target: HTMLElement, text: string): HTMLButtonElement {
  const rows: Element[] = Array.from(target.querySelectorAll('.heading-row'));
  const row: Element | undefined = rows.find(
    (r: Element): boolean => (r.querySelector('.heading-btn')?.textContent ?? '').trim() === text,
  );
  const caret: HTMLButtonElement | null | undefined = row?.querySelector<HTMLButtonElement>('button.caret');
  if (!caret) throw new Error(`no caret on heading '${text}'`);
  return caret;
}

function collapse(target: HTMLElement, text: string): void {
  caretOf(target, text).click();
  flushSync();
}

function isCollapsed(target: HTMLElement, text: string): boolean {
  return caretOf(target, text).getAttribute('aria-expanded') === 'false';
}

describe('Outline: collapsed headings', () => {

  it('a collapsed heading stays collapsed when lines are added above it', async () => {
    const docs: Writable<Record<string, MkdnDoc>> = writable({ a: mkdnDoc('/vault/a.md', NOTE_A) });
    const target: HTMLElement = mountOutline(`outline-spec-${++viewCounter}`, docs);
    await focusDoc('a');
    collapse(target, 'Alpha');
    docs.set({
      a: mkdnDoc('/vault/a.md', 'intro\n'
                              + '\n'
                              + NOTE_A),
    });
    flushSync();
    expect(isCollapsed(target, 'Alpha')).toBe(true);
    expect(headingTexts(target)).toEqual(['Alpha']);
  });

  it('a collapse in one document does not apply to another document in the same view', async () => {
    const docs: Writable<Record<string, MkdnDoc>> = writable({
      a: mkdnDoc('/vault/a.md', NOTE_A),
      b: mkdnDoc('/vault/b.md', NOTE_B),
    });
    const target: HTMLElement = mountOutline(`outline-spec-${++viewCounter}`, docs);
    await focusDoc('a');
    collapse(target, 'Alpha');
    await focusDoc('b');
    expect(isCollapsed(target, 'Beta')).toBe(false);
    expect(headingTexts(target)).toEqual(['Beta', 'Beta child']);
  });

  it('EDGE: a document shown again in the view keeps its own collapse', async () => {
    const docs: Writable<Record<string, MkdnDoc>> = writable({
      a: mkdnDoc('/vault/a.md', NOTE_A),
      b: mkdnDoc('/vault/b.md', NOTE_B),
    });
    const target: HTMLElement = mountOutline(`outline-spec-${++viewCounter}`, docs);
    await focusDoc('a');
    collapse(target, 'Alpha');
    await focusDoc('b');
    await focusDoc('a');
    expect(isCollapsed(target, 'Alpha')).toBe(true);
  });

  it('EDGE: expanding a collapsed heading shows its children again', async () => {
    const docs: Writable<Record<string, MkdnDoc>> = writable({ a: mkdnDoc('/vault/a.md', NOTE_A) });
    const target: HTMLElement = mountOutline(`outline-spec-${++viewCounter}`, docs);
    await focusDoc('a');
    collapse(target, 'Alpha');
    collapse(target, 'Alpha');
    expect(isCollapsed(target, 'Alpha')).toBe(false);
    expect(headingTexts(target)).toEqual(['Alpha', 'Alpha child']);
  });

  it('EDGE: the collapse persists with the view across a remount', async () => {
    const viewId: string = `outline-spec-${++viewCounter}`;
    const docs: Writable<Record<string, MkdnDoc>> = writable({ a: mkdnDoc('/vault/a.md', NOTE_A) });
    await focusDoc('a');
    collapse(mountOutline(viewId, docs), 'Alpha');
    unmountLast();
    expect(isCollapsed(mountOutline(viewId, docs), 'Alpha')).toBe(true);
  });

});
