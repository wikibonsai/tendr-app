import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';
import WindowStatusBar from '$lib/gui/components/widget/WindowStatusBar.svelte';
import { CTX } from '$lib/gui/context';
import { createConfigSignals } from '$lib/gui/state/config';
import { createBusy } from '$lib/gui/state/busy';
import type { Busy } from '$lib/gui/state/busy';
import { clearedEditorStatus } from '$lib/gui/state';
import { rigFocusItem } from '../../fixtures/focus-item';

/** the busy chip: a file op that outlasts the delay shows a sprout loader and its label */

let mounted: ReturnType<typeof mount> | null = null;
let fileOpBusy: Busy = createBusy();

function setup(): { chip: () => HTMLElement | null } {
  fileOpBusy = createBusy();
  mounted = mount(WindowStatusBar, {
    target: document.body,
    context: new Map<string, unknown>([
      [CTX.VAULT_CONFIG, createConfigSignals()],
      [CTX.DOCUMENTS, writable({})],
      [CTX.SETTINGS, writable({ path: '/vault' })],
      [CTX.FOCUS_ITEM, rigFocusItem(writable(''))],
      [CTX.SYNC_ERROR, writable(null)],
      [CTX.FILE_OP_BUSY, fileOpBusy],
      [CTX.EDITOR_STATUS, writable(clearedEditorStatus())],
    ]),
  });
  return { chip: () => document.body.querySelector<HTMLElement>('.busy-stat') };
}

/** an op the spec ends by hand */
function manualOp(): { op: () => Promise<void>; end: () => void } {
  let resolve: () => void = (): void => {};
  const pending: Promise<void> = new Promise<void>((res: () => void): void => { resolve = res; });
  return { op: (): Promise<void> => pending, end: (): void => resolve() };
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  vi.useRealTimers();
});

describe('WindowStatusBar: busy chip', () => {

  it('happy path: a file op still running after 300 ms shows the sprout loader and its label', async () => {
    const { chip } = setup();
    const m = manualOp();
    const done: Promise<void> = fileOpBusy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(300);
    flushSync();
    expect(chip()?.textContent?.trim()).toBe('renaming…');
    expect(chip()?.querySelector('.sprout-loader.mini')).not.toBeNull();
    m.end();
    await done;
  });

  it('happy path: the chip leaves when the op ends', async () => {
    const { chip } = setup();
    const m = manualOp();
    const done: Promise<void> = fileOpBusy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(300);
    m.end();
    await done;
    flushSync();
    expect(chip()).toBeNull();
  });

  it('edge case: a quick op never shows the chip', async () => {
    const { chip } = setup();
    const m = manualOp();
    const done: Promise<void> = fileOpBusy.run('renaming…', m.op);
    await vi.advanceTimersByTimeAsync(299);
    flushSync();
    expect(chip()).toBeNull();
    m.end();
    await done;
  });

  it('edge case: no op, no chip', () => {
    const { chip } = setup();
    flushSync();
    expect(chip()).toBeNull();
  });

});
