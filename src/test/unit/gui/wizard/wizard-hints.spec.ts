/**
 * the wizard's hint bar says what Enter with the primary modifier does: with "always open in
 * a new tab" on (the default) a plain Enter opens a new tab and the modifier opens in the
 * current tab; with it off the modifier opens the new tab. The modifier shows in the
 * platform's name (Cmd or Ctrl)
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import Wizard from '$lib/gui/wizard/Wizard.svelte';

interface Mounted {
  target: HTMLElement;
  instance: Record<string, unknown>;
}

let mounted: Mounted | null = null;

function mountWizard(settings: Record<string, unknown>): HTMLElement {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const synthConfig: Record<string, unknown> = {
    docTypeOpts: (): Record<string, unknown> => ({}),
    resolveMotif: (): Record<string, unknown> => ({ classes: [] }),
    vaultScope: (): { include: string[]; exclude: string[] } => ({ include: [], exclude: [] }),
  };
  const synthCaudex: Record<string, unknown> = {
    inst: (): { nodes: () => unknown[] } => ({ nodes: (): unknown[] => [] }),
    describeRef: (): { state: string } => ({ state: 'tended' }),
  };
  const instance: Record<string, unknown> = mount(Wizard, {
    target,
    props: { isOpen: true },
    context: new Map<string, unknown>([
      [CTX.SYNTH, { cmd: {}, config: synthConfig, caudex: synthCaudex }],
      [CTX.CAUDEX_SIGNALS, { revision: writable(1), ready: writable(true) }],
      [CTX.SETTINGS, writable({ path: '/vault', ...settings })],
      [CTX.VAULT_CONFIG, { subscribe: writable({}).subscribe }],
      [CTX.NAVIGATE, {}],
      [CTX.PLATFORM, { fs: { listDirEntries: async (): Promise<unknown[]> => [] } } ],
      [CTX.FILE_OPS, {}],
      [CTX.TOASTS, { fail: vi.fn() }],
      [CTX.FS_CHANGED, writable(0)],
      [CTX.IS_DARK, writable<boolean>(false)],
    ]),
  });
  mounted = { target, instance };
  flushSync();
  return target;
}

function hints(target: HTMLElement): string {
  return (target.querySelector('.wizard-hints') as HTMLElement).textContent ?? '';
}

afterEach(() => {
  if (mounted) {
    unmount(mounted.instance);
    mounted.target.remove();
    mounted = null;
  }
});

describe('the wizard hint for Enter with the primary modifier', () => {

  it('happy path: with the new-tab setting on (the default) the modifier opens in the current tab', () => {
    const target: HTMLElement = mountWizard({});
    expect(hints(target)).toContain('current tab');
    expect(hints(target)).not.toContain('new tab');
  });

  it('happy path: with the new-tab setting off the modifier opens a new tab', () => {
    const target: HTMLElement = mountWizard({ wikilinks: { alwaysNewTab: false } });
    expect(hints(target)).toContain('new tab');
    expect(hints(target)).not.toContain('current tab');
  });

  it('happy path: the modifier shows in the platform\'s name', () => {
    const target: HTMLElement = mountWizard({});
    expect(hints(target)).toContain('Cmd');
    expect(hints(target)).not.toContain('⌘');
  });

});
