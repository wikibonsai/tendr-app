/**
 * tests for startup theme resolution.
 *
 * A settings.json may carry the `theme: string` or a legacy `isDark: boolean`; a
 * dropped legacy signal would fall through to the OS preference and reopen a dark
 * app in light. resolveStartupTheme honors, in priority order: saved theme string →
 * legacy isDark → already-applied data-theme → legacy localStorage is-dark → OS
 * preference → default
 */
import { describe, it, expect } from 'vitest';
import { resolveStartupTheme } from '$lib/gui/state/theme-resolve';

const VALID = ['light', 'dark', 'day-garden', 'dark-forest'];
const isValidTheme = (t: string): boolean => VALID.includes(t);

function resolve(overrides: Partial<Parameters<typeof resolveStartupTheme>[0]> = {}): string {
  return resolveStartupTheme({
    settingsTheme: undefined,
    legacyIsDark: undefined,
    appliedTheme: null,
    storedIsDark: null,
    prefersDark: false,
    isValidTheme,
    defaultTheme: 'light',
    ...overrides,
  });
}

describe('theme-resolve', () => {

  describe('honors a saved theme string', () => {

    it('returns the saved theme (incl. named themes)', () => {
      expect(resolve({ settingsTheme: 'dark' })).toBe('dark');
      expect(resolve({ settingsTheme: 'dark-forest' })).toBe('dark-forest');
    });

    it('ignores an invalid saved theme and falls through', () => {
      expect(resolve({ settingsTheme: 'bogus', prefersDark: true })).toBe('dark');
    });

    it('a saved theme wins over a legacy isDark', () => {
      expect(resolve({ settingsTheme: 'light', legacyIsDark: true })).toBe('light');
    });

  });

  describe('legacy settings.isDark migration (the bug)', () => {

    it('migrates isDark when no theme string is present', () => {
      expect(resolve({ legacyIsDark: true })).toBe('dark');
      expect(resolve({ legacyIsDark: false })).toBe('light');
    });

    it('legacy dark wins over an applied light data-theme + light OS (reopen-to-light bug)', () => {
      expect(resolve({ legacyIsDark: true, appliedTheme: 'light', prefersDark: false })).toBe('dark');
    });

  });

  describe('fallback chain when no saved/legacy settings signal', () => {

    it('honors the already-applied data-theme (survives route nav / zen return)', () => {
      expect(resolve({ appliedTheme: 'dark-forest' })).toBe('dark-forest');
    });

    it('honors legacy localStorage is-dark', () => {
      expect(resolve({ storedIsDark: 'true' })).toBe('dark');
      expect(resolve({ storedIsDark: 'false' })).toBe('light');
    });

    it('falls back to OS preference, then the default', () => {
      expect(resolve({ prefersDark: true })).toBe('dark');
      expect(resolve({ prefersDark: false, defaultTheme: 'light' })).toBe('light');
    });

  });

});
