/**
 * custom hotkeys are a setting: each rebind, reset and reset-all in the panel lands the
 * custom bindings (the diffs from the defaults) on the settings draft, which the modal
 * commits to the settings store and saves. The panel is mounted as SettingsPageHotkeys
 * mounts it, over the app's hotkeys store
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

import HotkeysPanel from '$lib/gui/interact/hotkeys/HotkeysPanel.svelte';
import { hotkeys, isRecording } from '$lib/gui/interact/hotkeys/store';

describe('HotkeysPanel: a rebind lands on the settings draft', () => {

  let target: HTMLElement;
  let page: Record<string, unknown> | null = null;

  function render(draft: Record<string, unknown>): HTMLElement {
    target = document.body.appendChild(document.createElement('div'));
    page = mount(HotkeysPanel, { target, props: { draft } });
    flushSync();
    return target;
  }

  /** the row for a binding, by its label */
  function row(root: HTMLElement, label: string): HTMLElement {
    const rows: HTMLElement[] = [...root.querySelectorAll<HTMLElement>('.binding-row')];
    const found: HTMLElement | undefined = rows.find((r: HTMLElement): boolean => r.querySelector('.binding-label')?.textContent === label);
    if (!found) throw new Error(`no binding row labelled ${label}`);
    return found;
  }

  function click(el: Element | null): void {
    if (!el) throw new Error('nothing to click');
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
  }

  afterEach(() => {
    if (page) void unmount(page);
    page = null;
    target?.remove();
    hotkeys.resetAll();
    isRecording.set(false);
  });

  it('happy path: recording a new combo and saving it writes the custom binding to draft.hotkeys', () => {
    const draft: Record<string, unknown> = {};
    const root: HTMLElement = render(draft);
    click(row(root, 'Save File').querySelector('.key-cell'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', metaKey: true, shiftKey: true, bubbles: true }));
    flushSync();
    click(row(root, 'Save File').querySelector('.icon-btn.confirm'));
    expect(hotkeys.getKey('global.save')).toBe('Cmd+Shift+S');
    expect(draft.hotkeys).toEqual({ 'global.save': 'Cmd+Shift+S' });
  });

  it('happy path: resetting one binding to its default drops it from draft.hotkeys', () => {
    hotkeys.setKey('global.save', 'Cmd+Shift+S');
    const draft: Record<string, unknown> = { hotkeys: { 'global.save': 'Cmd+Shift+S' } };
    const root: HTMLElement = render(draft);
    click(row(root, 'Save File').querySelector('.icon-btn.reset'));
    expect(hotkeys.getKey('global.save')).toBe('Cmd+S');
    expect(draft.hotkeys).toEqual({});
  });

  it('happy path: Reset All leaves draft.hotkeys empty', () => {
    hotkeys.setKey('global.save', 'Cmd+Shift+S');
    hotkeys.setKey('global.wizard', 'Cmd+P');
    const draft: Record<string, unknown> = { hotkeys: { 'global.save': 'Cmd+Shift+S', 'global.wizard': 'Cmd+P' } };
    const root: HTMLElement = render(draft);
    click(root.querySelector('.btn-reset-all'));
    expect(hotkeys.getKey('global.save')).toBe('Cmd+S');
    expect(hotkeys.getKey('global.wizard')).toBe('Cmd+K');
    expect(draft.hotkeys).toEqual({});
  });

  it('edge case: cancelling a recording leaves the draft alone', () => {
    const draft: Record<string, unknown> = {};
    const root: HTMLElement = render(draft);
    click(row(root, 'Save File').querySelector('.key-cell'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', metaKey: true, shiftKey: true, bubbles: true }));
    flushSync();
    click(row(root, 'Save File').querySelector('.hk-cancel'));
    expect(hotkeys.getKey('global.save')).toBe('Cmd+S');
    expect(draft.hotkeys).toBeUndefined();
  });

});
