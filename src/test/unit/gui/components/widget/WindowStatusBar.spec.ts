import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get, writable } from 'svelte/store';
import WindowStatusBar from '$lib/gui/components/widget/WindowStatusBar.svelte';
import { readSource } from '../../../fixtures/source';
import { CTX } from '$lib/gui/context';
import { createConfigSignals } from '$lib/gui/state/config';
import { createBusy } from '$lib/gui/state/busy';
import { clearedEditorStatus } from '$lib/gui/state';
import { rigFocusItem } from '../../fixtures/focus-item';

/** the config error chip: the trace a dismissed toast leaves while the failure stands */

const BROKEN: string = 'config: failed to load config.toml: bad toml';

let mounted: ReturnType<typeof mount> | null = null;

function setup(): {
  signals: ReturnType<typeof createConfigSignals>;
  chip: () => HTMLButtonElement | null;
} {
  const signals = createConfigSignals();
  mounted = mount(WindowStatusBar, {
    target: document.body,
    context: new Map<string, unknown>([
      [CTX.VAULT_CONFIG, signals],
      [CTX.DOCUMENTS, writable({})],
      [CTX.SETTINGS, writable({ path: '/vault' })],
      [CTX.FOCUS_ITEM, rigFocusItem(writable(''))],
      [CTX.SYNC_ERROR, writable(null)],
      [CTX.FILE_OP_BUSY, createBusy()],
      [CTX.EDITOR_STATUS, writable(clearedEditorStatus())],
    ]),
  });
  return { signals, chip: () => document.body.querySelector<HTMLButtonElement>('.config-chip') };
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
});

describe('WindowStatusBar — config error chip', () => {

  it('stays away while the toast is up', () => {
    const { signals, chip } = setup();
    signals.onChange({ config: null, loading: false, error: BROKEN });
    flushSync();
    expect(chip()).toBeNull();
  });

  it('shows once dismissed, with the message on hover; a click brings the toast back', () => {
    const { signals, chip } = setup();
    signals.onChange({ config: null, loading: false, error: BROKEN });
    signals.errorDismissed.set(true);
    flushSync();
    expect(chip()?.title).toBe(BROKEN);
    chip()!.click();
    flushSync();
    expect(get(signals.errorDismissed)).toBe(false);
    expect(chip()).toBeNull();
  });

  it('leaves on a clean load', () => {
    const { signals, chip } = setup();
    signals.onChange({ config: null, loading: false, error: BROKEN });
    signals.errorDismissed.set(true);
    flushSync();
    signals.onChange({ config: null, loading: false, error: null });
    flushSync();
    expect(chip()).toBeNull();
  });

});

describe('WindowStatusBar: encoding chip', () => {

  /** the declarations of the component's own `.<className>` rule */
  function ruleOf(source: string, className: string): string {
    const rule: RegExpMatchArray | null = source.match(new RegExp(`\\n\\s*\\.${className}\\s*\\{([^}]*)\\}`));
    if (!rule) throw new Error(`WindowStatusBar.svelte has no .${className} rule`);
    return rule[1];
  }

  it('the encoding sits in its own chip', () => {
    setup();
    flushSync();
    expect(document.body.querySelector('.encoding-stat')?.textContent).toBe('UTF-8');
  });

  it('the chip is outlined in the separator line color with the status chips\' corners', () => {
    const rule: string = ruleOf(readSource('src/lib/gui/components/widget/WindowStatusBar.svelte'), 'encoding-stat');
    expect(rule).toMatch(/border:\s*1px solid var\(--wb-accent-color-light\);/);
    expect(rule).toMatch(/border-radius:\s*4px;/);
  });

});
