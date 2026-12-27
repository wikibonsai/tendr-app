import { describe, expect, it } from 'vitest';
import capabilityJson from '../../../../src-tauri/capabilities/default.json';

// `core:window:default` (inside `core:default`) allows only the window reads: is-fullscreen,
// inner and outer size and position, scale factor, monitors, title, theme. Each window
// command the app calls that changes the window needs its own entry, or tauri refuses the
// call (`window.set_fullscreen not allowed`) and the window keeps the state it had
describe('capabilities: the window commands the app calls are allowed', () => {

  interface ScopedPermission { identifier: string }
  interface Capability { permissions: (string | ScopedPermission)[] }

  const capability: Capability = capabilityJson as Capability;
  const permissions: string[] = capability.permissions.map((p: string | ScopedPermission): string => (typeof p === 'string' ? p : p.identifier));

  it('set-fullscreen: the window restore (gui/state/window-state.ts) and the vault picker enter or leave fullscreen', () => {
    expect(permissions).toContain('core:window:allow-set-fullscreen');
  });

  it('set-size: the window restore and the vault picker resize the window', () => {
    expect(permissions).toContain('core:window:allow-set-size');
  });

  it('unmaximize: the vault picker leaves a maximized window before resizing it', () => {
    expect(permissions).toContain('core:window:allow-unmaximize');
  });

  it('center: the vault picker centers its compact window', () => {
    expect(permissions).toContain('core:window:allow-center');
  });

  it('show: the boot gate (host/boot-show.ts) reveals the window, which is created hidden', () => {
    expect(permissions).toContain('core:window:allow-show');
  });

  it('set-focus: the boot gate focuses the revealed window', () => {
    expect(permissions).toContain('core:window:allow-set-focus');
  });

});
