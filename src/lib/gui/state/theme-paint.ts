/**
 * the theme on the page: `<html data-theme>`, which the palette CSS keys on. Every paint
 * remembers the theme in localStorage, and app.html's inline script paints the remembered
 * theme before the app runs, so a reload (a vault switch) keeps the theme instead of showing
 * the default for a frame. The app re-resolves the theme once the vault's settings load
 * (theme-resolve.ts), and that paint is remembered in turn
 */
import { writeLocalStorage } from '$lib/system/local-storage';

/** the localStorage key app.html reads before the app runs */
export const THEME_KEY: string = 'theme';

export function paintTheme(root: HTMLElement, theme: string): void {
  root.setAttribute('data-theme', theme);
  writeLocalStorage(THEME_KEY, theme);
}
