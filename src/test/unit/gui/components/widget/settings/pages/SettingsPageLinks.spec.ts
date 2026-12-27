import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SettingsPageLinks from '$lib/gui/components/widget/settings/pages/SettingsPageLinks.svelte';

describe('SettingsPageLinks: HTTPS only', () => {

  let target: HTMLElement;
  let page: Record<string, unknown> | null = null;

  function render(draft: Record<string, unknown>): HTMLInputElement {
    target = document.body.appendChild(document.createElement('div'));
    page = mount(SettingsPageLinks, { target, props: { draft } });
    flushSync();
    return target.querySelector('#web-https') as HTMLInputElement;
  }

  afterEach(() => {
    if (page) void unmount(page);
    page = null;
    target?.remove();
  });

  it('defaults to off', () => {
    expect(render({}).checked).toBe(false);
  });

  it('shows the stored choice', () => {
    expect(render({ webLinks: { httpsOnly: true } }).checked).toBe(true);
  });

  it('turning it on lands on the draft', () => {
    const draft: Record<string, unknown> = {};
    const toggle: HTMLInputElement = render(draft);
    toggle.click();
    flushSync();
    expect(draft.webLinks).toEqual({ httpsOnly: true });
  });

  it('EDGE: turning it off is stored as off, not removed', () => {
    const draft: Record<string, unknown> = { webLinks: { httpsOnly: true } };
    const toggle: HTMLInputElement = render(draft);
    toggle.click();
    flushSync();
    expect(draft.webLinks).toEqual({ httpsOnly: false });
  });

});
