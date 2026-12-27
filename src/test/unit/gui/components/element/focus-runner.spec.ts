/**
 * `FocusRunner` self-gates on the focusRunner setting — the single place the "focus runner
 * on/off" decision lives, so consumers (View, CodeMirrorEditor, KnowtreeStatus) just
 * render <FocusRunner> without each re-checking the setting
 */
import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import FocusRunnerHarness, { type FocusRunnerHarnessApi } from './fixtures/FocusRunnerHarness.svelte';
import { reactiveProps } from '../../tools/fixtures/reactive-props.svelte';

function mountHarness(opts: { initialEnabled?: boolean } = {}): {
  api: FocusRunnerHarnessApi; target: HTMLElement; destroy: () => void;
} {
  let api: FocusRunnerHarnessApi | undefined;
  const props = reactiveProps({ ...opts, onapi: (a: FocusRunnerHarnessApi): void => { api = a; } });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, any> = mount(FocusRunnerHarness, { target, props });
  flushSync();
  return { api: api!, target, destroy: (): void => { unmount(instance); target.remove(); } };
}

/**
 * the sweep element only exists while a run is playing (jsdom never fires animationend,
 * so it persists after a bump — convenient for asserting presence)
 */
const swept = (target: HTMLElement): boolean => target.querySelector('.focus-runner') !== null;

describe('FocusRunner self-gating', () => {

  it('plays a sweep when the setting is on and the token bumps', () => {
    const { api, target, destroy } = mountHarness({ initialEnabled: true });
    expect(swept(target)).toBe(false);
    api.bumpToken();
    flushSync();
    expect(swept(target)).toBe(true);
    destroy();
  });

  it('does NOT play when the setting is off', () => {
    const { api, target, destroy } = mountHarness({ initialEnabled: false });
    api.bumpToken();
    flushSync();
    expect(swept(target)).toBe(false);
    destroy();
  });

  it('starts playing again once the setting is turned back on', () => {
    const { api, target, destroy } = mountHarness({ initialEnabled: false });
    api.bumpToken();
    flushSync();
    expect(swept(target)).toBe(false);
    api.setEnabled(true);
    api.bumpToken();
    flushSync();
    expect(swept(target)).toBe(true);
    destroy();
  });

});
