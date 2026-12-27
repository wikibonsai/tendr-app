import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { CTX } from '$lib/gui/context';
import SettingsPageVault from '$lib/gui/components/widget/settings/pages/SettingsPageVault.svelte';

describe('SettingsPageVault — membership patterns', () => {

  let target: HTMLElement;
  let page: Record<string, unknown> | null = null;

  afterEach(() => {
    if (page) void unmount(page);
    page = null;
    target?.remove();
  });

  it('happy path: the Exclude example shows one pattern per line, as the field takes them', () => {
    target = document.body.appendChild(document.createElement('div'));
    const context: Map<string, unknown> = new Map<string, unknown>([
      [CTX.CONFIG_DRAFT, { config: {}, format: 'toml' }],
      [CTX.SYNTH, { config: { docTypeOpts: (): Record<string, unknown> => ({}) } }],
    ]);
    page = mount(SettingsPageVault, { target, context, props: { config: {}, draft: {}, onChangeVault: (): void => {} } });
    flushSync();
    expect((target.querySelector('#vault-exclude') as HTMLTextAreaElement).placeholder).toBe('drafts\n' + '*.tmp.md');
  });

});
