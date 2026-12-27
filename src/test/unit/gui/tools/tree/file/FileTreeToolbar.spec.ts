import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import type { VaultInfo } from '$lib/system/types';
import FileTreeToolbar from '$lib/gui/tools/tree/file/FileTreeToolbar.svelte';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import { createToasts } from '$lib/gui/interact/toast';
import { addComponentCss } from '../../../../fixtures/component-css';
import { hoverText } from '../../../../fixtures/hover';

/**
 * the vault header: the vault switcher's menu opens inside the root cell, which carries
 * its own hover text. Each menu row's hover shows that row's text, never the header's
 */

const refusal: string = 'missing: /vaults/never-opened has no .tendr folder, so it is not a vault';

let target: HTMLElement;
let instance: Record<string, unknown> | null = null;
let removeCss: (() => void) | null = null;

function render(): void {
  removeCss = addComponentCss('src/lib/gui/components/widget/ContextMenu.svelte');
  const list: VaultInfo[] = [
    { path: '/vaults/current', name: 'current', error: null },
    { path: '/vaults/never-opened', name: 'never-opened', error: refusal },
    { path: '/vaults/second', name: 'second', error: null },
  ];
  const context: Map<string, unknown> = new Map();
  context.set(CTX.VAULTS, { subscribe: writable(list).subscribe, load: vi.fn().mockResolvedValue(undefined) });

  context.set(CTX.SETTINGS, writable({ path: '/vaults/current' }));

  context.set(CTX.VAULT_SWITCH, async (): Promise<void> => {});

  context.set(CTX.PLATFORM, {});

  context.set(CTX.SYNTH, {});

  context.set(CTX.TOASTS, createToasts());
  target = document.body.appendChild(document.createElement('div'));
  instance = mount(FileTreeToolbar, {
    target,
    context,
    props: {
      rootName: 'current',
      rootPath: '/vaults/current',
      follow: false,
      ontogglefollow: (): void => {},
      onexpandall: (): void => {},
      oncollapseall: (): void => {},
      oncreatefolder: (): void => {},
      oncreatefile: (): void => {},
      logReveal: createLogReveal(),
    },
  });
  flushSync();
}

function openSwitcher(): HTMLElement[] {
  (target.querySelector('.vault-caret-anchor button') as HTMLButtonElement).click();
  flushSync();
  return Array.from(target.querySelectorAll('.context-menu li'));
}

afterEach((): void => {
  if (instance) { unmount(instance); instance = null; }
  target?.remove();
  removeCss?.();
  removeCss = null;
});

describe('FileTreeToolbar vault switcher hover', () => {

  it('happy path: a greyed vault shows why it cannot open', () => {
    render();
    const rows: HTMLElement[] = openSwitcher();
    expect(rows.map((li: HTMLElement): string => (li.textContent ?? '').trim())).toEqual(['never-opened', 'second', 'Create new vault']);
    expect(hoverText(rows[0])).toBe(refusal);
  });

  it('edge case: a vault row and Create new vault show no tooltip, not the header\'s', () => {
    render();
    const rows: HTMLElement[] = openSwitcher();
    expect(hoverText(rows[1])).toBe('');
    expect(hoverText(rows[2])).toBe('');
  });

  it('happy path: the vault header still shows its own hover text', () => {
    render();
    expect(hoverText(target.querySelector('.root-cell') as HTMLElement)).toMatch(/^\/vaults\/current\s\(click to select the vault root\)$/);
  });

  it('happy path: the vault header\'s hover text shows the path and the hint on their own lines', () => {
    render();
    expect(hoverText(target.querySelector('.root-cell') as HTMLElement)).toBe('/vaults/current\n' + '(click to select the vault root)');
  });

});
