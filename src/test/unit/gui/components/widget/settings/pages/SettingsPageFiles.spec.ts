import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SettingsPageFiles from '$lib/gui/components/widget/settings/pages/SettingsPageFiles.svelte';

describe('SettingsPageFiles — when a name is already in use', () => {

  let target: HTMLElement;
  let page: Record<string, unknown> | null = null;

  function render(draft: Record<string, unknown>): HTMLSelectElement {
    target = document.body.appendChild(document.createElement('div'));
    page = mount(SettingsPageFiles, { target, props: { draft, globalConfirmsOff: false, confirmTypes: {} } });
    flushSync();
    return target.querySelector('#nameConflictDefault') as HTMLSelectElement;
  }

  afterEach(() => {
    if (page) void unmount(page);
    page = null;
    target?.remove();
  });

  it('offers asking first, then the four options', () => {
    const select: HTMLSelectElement = render({});
    expect([...select.options].map((o: HTMLOptionElement): string => o.value))
      .toEqual(['ask', 'open', 'alter', 'overwrite', 'abort']);
  });

  it('defaults to asking', () => {
    expect(render({}).value).toBe('ask');
  });

  it('shows the stored choice', () => {
    expect(render({ nameConflictDefault: 'abort' }).value).toBe('abort');
  });

  it('a change lands on the draft', () => {
    const draft: Record<string, unknown> = {};
    const select: HTMLSelectElement = render(draft);
    select.value = 'overwrite';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(draft.nameConflictDefault).toBe('overwrite');
  });

  it('stays usable when the confirmation master switch is off', () => {
    target = document.body.appendChild(document.createElement('div'));
    page = mount(SettingsPageFiles, { target, props: { draft: {}, globalConfirmsOff: true, confirmTypes: {} } });
    flushSync();
    expect((target.querySelector('#nameConflictDefault') as HTMLSelectElement).disabled).toBe(false);
  });

});
