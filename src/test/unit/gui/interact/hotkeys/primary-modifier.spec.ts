/**
 * the primary modifier: Cmd (metaKey) on macOS, Ctrl (ctrlKey) on Windows and Linux. The
 * `Cmd` and `Ctrl` tokens in a combo both name it, and the matcher, the recorder and the
 * display agree on each platform
 */
import { describe, it, expect } from 'vitest';

import { primaryModifier, matchesEvent, eventToCombo, formatCombo } from '$lib/gui/interact/hotkeys/store';

const MAC_UA: string = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const WINDOWS_UA: string = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
const LINUX_UA: string = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Safari/605.1.15';

function keyEvent(opts: { key: string; metaKey?: boolean; ctrlKey?: boolean }): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: opts.key, metaKey: opts.metaKey ?? false, ctrlKey: opts.ctrlKey ?? false });
}

describe('primaryModifier', () => {

  it('happy path: macOS uses Cmd (metaKey)', () => {
    expect(primaryModifier(MAC_UA)).toBe('meta');
  });

  it('happy path: Windows uses Ctrl (ctrlKey)', () => {
    expect(primaryModifier(WINDOWS_UA)).toBe('ctrl');
  });

  it('happy path: Linux uses Ctrl (ctrlKey)', () => {
    expect(primaryModifier(LINUX_UA)).toBe('ctrl');
  });

});

describe('matchesEvent by platform', () => {

  it('happy path: on Windows and Linux, Ctrl+K matches a Cmd+K binding', () => {
    expect(matchesEvent(keyEvent({ key: 'k', ctrlKey: true }), 'Cmd+K', 'ctrl')).toBe(true);
  });

  it('happy path: on Windows and Linux, Ctrl+S matches a Ctrl+S binding', () => {
    expect(matchesEvent(keyEvent({ key: 's', ctrlKey: true }), 'Ctrl+S', 'ctrl')).toBe(true);
  });

  it('edge case: on Windows and Linux, the Windows key does not stand in for Ctrl', () => {
    expect(matchesEvent(keyEvent({ key: 'k', metaKey: true }), 'Cmd+K', 'ctrl')).toBe(false);
  });

  it('edge case: on macOS, the physical Ctrl key does not stand in for Cmd', () => {
    expect(matchesEvent(keyEvent({ key: 'k', ctrlKey: true }), 'Cmd+K', 'meta')).toBe(false);
  });

});

describe('eventToCombo by platform', () => {

  it('happy path: on Windows and Linux, Ctrl+K records as the Cmd+K token', () => {
    expect(eventToCombo(keyEvent({ key: 'k', ctrlKey: true }), 'ctrl')).toBe('Cmd+K');
  });

  it('edge case: on Windows and Linux, the Windows key records no modifier', () => {
    expect(eventToCombo(keyEvent({ key: 'k', metaKey: true }), 'ctrl')).toBe('K');
  });

  it('edge case: on macOS, the physical Ctrl key records no modifier', () => {
    expect(eventToCombo(keyEvent({ key: 'k', ctrlKey: true }), 'meta')).toBe('K');
  });

});

describe('formatCombo by platform', () => {

  it('happy path: Windows and Linux show Ctrl and Alt', () => {
    expect(formatCombo('Cmd+Option+F', 'ctrl')).toBe('Ctrl+Alt+F');
  });

  it('happy path: macOS shows Cmd and Option', () => {
    expect(formatCombo('Ctrl+Alt+F', 'meta')).toBe('Cmd+Option+F');
  });

});
