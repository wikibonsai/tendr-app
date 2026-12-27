import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import type { almanac } from '@wikibonsai/synth-core';

import { CTX } from '$lib/gui/context';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import KnowtreeToolbar from '$lib/gui/tools/tree/know/KnowtreeToolbar.svelte';
import { hoverText } from '../../../../fixtures/hover';

/**
 * the knowtree header: the root row's hover text names the root, then says what a click does.
 * The root's node marker reads the vault config and synth's motif from context
 */

let target: HTMLElement;
let instance: Record<string, unknown> | null = null;

function render(): void {
  const context: Map<string, unknown> = new Map<string, unknown>([
    [CTX.VAULT_CONFIG, writable(null)],
    [CTX.SYNTH, { config: { resolveMotif: (): almanac.Motif => ({ classes: [] }) as unknown as almanac.Motif } }],
    [CTX.NAVIGATE, {}],
    [CTX.IS_DARK, writable<boolean>(false)],
  ]);
  target = document.body.appendChild(document.createElement('div'));
  instance = mount(KnowtreeToolbar, {
    target,
    context,
    props: {
      rootName: 'i.bonsai',
      follow: false,
      ontogglefollow: (): void => {},
      onexpandall: (): void => {},
      oncollapseall: (): void => {},
      oncreatebranch: (): void => {},
      oncreateleaf: (): void => {},
      onopenroot: (): void => {},
      logReveal: createLogReveal(),
    },
  });
  flushSync();
}

afterEach((): void => {
  if (instance) { unmount(instance); instance = null; }
  target?.remove();
});

describe('KnowtreeToolbar root hover', () => {

  it('happy path: the root row\'s hover text shows the root name and the hint on their own lines', () => {
    render();
    expect(hoverText(target.querySelector('.root-cell') as HTMLElement)).toBe('i.bonsai\n' + '(click name to open · click row to add at root)');
  });

});
