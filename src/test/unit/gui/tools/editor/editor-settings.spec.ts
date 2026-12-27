import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import EditorSettings from '$lib/gui/tools/editor/EditorSettings.svelte';

describe('EditorSettings: the Auto save toggle', () => {

  let target: HTMLElement;
  let page: Record<string, unknown> | null = null;

  function render(draft: Record<string, unknown>, apply: () => void = (): void => {}): HTMLInputElement {
    target = document.body.appendChild(document.createElement('div'));
    page = mount(EditorSettings, { target, props: { draft: draft as unknown as Settings, apply } });
    flushSync();
    return target.querySelector('#ed-auto-save') as HTMLInputElement;
  }

  afterEach(() => {
    if (page) void unmount(page);
    page = null;
    target?.remove();
  });

  it('happy path: shows on when the setting is absent', () => {
    expect(render({}).checked).toBe(true);
  });

  it('happy path: shows off when the setting is false', () => {
    expect(render({ autoSave: false }).checked).toBe(false);
  });

  it('happy path: switching it off lands false on the draft and applies it', () => {
    const draft: Record<string, unknown> = {};
    const apply: ReturnType<typeof vi.fn<() => void>> = vi.fn<() => void>();
    const toggle: HTMLInputElement = render(draft, apply);
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    expect(draft.autoSave).toBe(false);
    expect(apply).toHaveBeenCalledOnce();
  });

});
