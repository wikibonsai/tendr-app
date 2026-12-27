/**
 * the console-dock shortcut (⌘/Ctrl+Alt+D): a capture-phase listener (editor hotkeys swallow
 * bubbling keydowns) that toggles the shared consoleOpen store, only while the General tab's
 * debug toggle is on (consoleEnabled). The debug toggle alone decides, in every build.
 *
 * No throw paths here, so the failure tier is the GUARD branch: debug off, absent, or another
 * chord leaves the console closed
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { get, writable } from 'svelte/store';
import type { Writable } from 'svelte/store';

import { consoleEnabled, mountConsoleShortcut } from '$lib/gui/interact/console-shortcut';

function pressChord(): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', metaKey: true, altKey: true }));
}

const debugOn: { on: boolean } = { on: true };
const getSettings = (): Settings => ({ debug: debugOn.on } as Settings);

describe('consoleEnabled', () => {

  it('debug on: enabled', () => {
    expect(consoleEnabled({ debug: true } as Settings)).toBe(true);
  });

  it('EDGE: debug off or absent: disabled', () => {
    expect(consoleEnabled({ debug: false } as Settings)).toBe(false);
    expect(consoleEnabled({} as Settings)).toBe(false);
  });

});

describe('mountConsoleShortcut', () => {

  let cleanup: (() => void) | undefined;
  let consoleOpen: Writable<boolean>;

  beforeEach(() => { debugOn.on = true; consoleOpen = writable(false); });
  afterEach(() => { cleanup?.(); cleanup = undefined; });

  it('⌘⌥D toggles the console store', () => {
    cleanup = mountConsoleShortcut(getSettings, consoleOpen);
    pressChord();
    expect(get(consoleOpen)).toBe(true);
    pressChord();
    expect(get(consoleOpen)).toBe(false);
  });

  it('other chords are ignored (no accidental toggles)', () => {
    cleanup = mountConsoleShortcut(getSettings, consoleOpen);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', metaKey: true }));   // no alt
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', metaKey: true, altKey: true }));
    expect(get(consoleOpen)).toBe(false);
  });

  it('debug off: the chord does nothing; turning debug on enables it without a remount', () => {
    debugOn.on = false;
    cleanup = mountConsoleShortcut(getSettings, consoleOpen);
    pressChord();
    expect(get(consoleOpen)).toBe(false);
    debugOn.on = true;
    pressChord();
    expect(get(consoleOpen)).toBe(true);
  });

  it('cleanup removes the listener', () => {
    cleanup = mountConsoleShortcut(getSettings, consoleOpen);
    cleanup();
    cleanup = undefined;
    pressChord();
    expect(get(consoleOpen)).toBe(false);
  });

});
