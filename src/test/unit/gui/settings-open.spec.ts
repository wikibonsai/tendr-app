import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { createSettingsOpenReq } from '$lib/gui/state/settings-open';
import type { SettingsOpenReq } from '$lib/gui/state/settings-open';

describe('settingsOpenReq.open', () => {

  let settingsOpenReq: SettingsOpenReq;
  beforeEach(() => { settingsOpenReq = createSettingsOpenReq(); });

  it('publishes the requested page', () => {
    settingsOpenReq.open('files');
    expect(get(settingsOpenReq)?.page).toBe('files');
  });

  it('carries an optional scroll target', () => {
    settingsOpenReq.open('files', 'confirm-master');
    expect(get(settingsOpenReq)?.scrollTo).toBe('confirm-master');
  });

  it('clears a stale scroll target when the next request has none', () => {
    settingsOpenReq.open('files', 'confirm-master');
    settingsOpenReq.open('files');
    expect(get(settingsOpenReq)?.scrollTo).toBeUndefined();
  });

  it('bumps the counter on every request so repeat requests re-fire', () => {
    settingsOpenReq.open('files');
    const first = get(settingsOpenReq)!.n;
    settingsOpenReq.open('files');
    expect(get(settingsOpenReq)!.n).toBe(first + 1);
  });

});
