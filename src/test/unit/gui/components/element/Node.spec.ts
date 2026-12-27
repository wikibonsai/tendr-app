import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import type { almanac } from '@wikibonsai/synth-core';

import Node from '$lib/gui/components/element/Node.svelte';

/**
 * the shared node marker. Its look is resolved by almanac via `config.resolveMotif` and
 * applied straight through: the dot wears `motif.classes` (the state ⊃ kind ⊃ type cascade),
 * dims on `motif.muted`, and fills with `motif.color` when a doctype declares one. There is NO
 * structural branch/zombie re-detection — the dot's class IS whatever the Motif carries — and
 * the doctype ICON is intentionally NOT rendered (the compact marker stays a colored dot).
 * Pins: an icon is ignored (dot still shows); a color fills the dot; a zombie wears
 * `wb-state--zombie` + `.muted` with no inline color; the index doctype wears `wb-type--index`
 * (the branch); a plain doc wears `wb-type--doc`.
 *
 * Node reads getVaultConfig(), getSynth() and getIsDark() from context, so mount() seeds a Map with the
 * config signals (subscribe), a synth.config.resolveMotif stub returning the Motif under test and a light theme
 */
function mountNode(props: { filename?: string; isZombie?: boolean }, motif: almanac.Motif): {
  icon: () => HTMLElement | null;
  dot: () => HTMLElement | null;
  destroy: () => void;
} {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const config = {
    // minimal readable-store contract so `$config` auto-subscription works
    subscribe: (run: (v: unknown) => void) => { run(null); return () => {}; },
  };
  const synth = { config: { resolveMotif: (): almanac.Motif => motif } };
  const instance = mount(Node, {
    target,
    props: { filename: 'foo', isZombie: false, ...props },
    context: new Map<string, unknown>([['vaultConfig', config], ['synth', synth], ['isDark', writable<boolean>(false)]]),   // CTX.VAULT_CONFIG, CTX.SYNTH, CTX.IS_DARK
  });
  flushSync();
  return {
    icon: () => target.querySelector('.node-icon') as HTMLElement | null,
    dot: () => target.querySelector('.node-dot') as HTMLElement | null,
    destroy: () => { unmount(instance); target.remove(); },
  };
}

describe('Node (the shared status marker)', () => {

  it('a doctype icon is NOT rendered — the dot still shows (icon dropped from the marker)', () => {
    const n = mountNode({}, { classes: ['wb-type--doc', 'wb-type--book'], color: '#4477CC', icon: { text: '📚' }, muted: false });
    expect(n.icon()).toBeNull();                                   // the emoji is ignored here
    expect(n.dot()).not.toBeNull();                               // the colored dot renders instead
    // the declared color is nudged to the active theme (default test theme is light → darken 15%):
    // #4477CC → #3a65ad (the color math itself is pinned in doctype-colors.spec)
    expect(n.dot()?.getAttribute('style') ?? '').toContain('#3a65ad');
    n.destroy();
  });

  it('no icon → the dot wears motif.classes, filled with the doctype color', () => {
    const n = mountNode({}, { classes: ['wb-type--doc'], color: '#31AF31', muted: false });
    expect(n.icon()).toBeNull();
    const dot = n.dot();
    expect(dot?.classList.contains('wb-type--doc')).toBe(true);
    // theme-nudged (light darken): #31AF31 → #2a952a
    expect(dot?.getAttribute('style') ?? '').toContain('#2a952a');
    n.destroy();
  });

  it('zombie → wb-state--zombie + .muted, no inline doctype color', () => {
    const n = mountNode({ isZombie: true }, { classes: ['wb-state--zombie'], muted: true });
    const dot = n.dot();
    expect(dot?.classList.contains('wb-state--zombie')).toBe(true);
    expect(dot?.classList.contains('muted')).toBe(true);
    expect(dot?.getAttribute('style') ?? '').toBe('');   // docstate precedes doctype — no color
    n.destroy();
  });

  it('the index doctype → wb-type--index (the branch), NOT a structural flag', () => {
    const n = mountNode({}, { classes: ['wb-type--doc', 'wb-type--index'], muted: false });   // no config color
    const dot = n.dot();
    expect(dot?.classList.contains('wb-type--index')).toBe(true);
    expect(dot?.classList.contains('wb-state--zombie')).toBe(false);
    n.destroy();
  });

  it('a plain doc → wb-type--doc', () => {
    const n = mountNode({}, { classes: ['wb-type--doc'], muted: false });
    const dot = n.dot();
    expect(dot?.classList.contains('wb-type--doc')).toBe(true);
    expect(dot?.classList.contains('wb-type--index')).toBe(false);
    n.destroy();
  });

});
