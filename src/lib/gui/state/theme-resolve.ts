/** the theme signals a returning user might carry, gathered by the caller for startup */
export interface ThemeResolveInputs {
  /** current format: settings.theme (a palette key) */
  settingsTheme: string | undefined;
  /** legacy format: settings.isDark (boolean) from an old settings.json */
  legacyIsDark: boolean | undefined;
  /** the theme already on <html data-theme> (survives route nav / zen return) */
  appliedTheme: string | null | undefined;
  /** legacy format: localStorage 'is-dark' ('true' | 'false' | null) */
  storedIsDark: string | null | undefined;
  /** OS preference (prefers-color-scheme: dark) */
  prefersDark: boolean;
  /** is `t` a known palette theme key */
  isValidTheme: (t: string) => boolean;
  /** the palette default (used when nothing else resolves + OS is light) */
  defaultTheme: string;
}

/**
 * pick the theme to apply on load from every signal a returning user might carry, newest
 * format first; a settings.json from before the theme string still restores dark through its
 * `isDark` boolean. Pure + side-effect-free: the caller owns reading document, localStorage
 * and matchMedia
 */
export function resolveStartupTheme(i: ThemeResolveInputs): string {
  const valid = (t: string | null | undefined): t is string => !!t && i.isValidTheme(t);

  // 1. current format — an explicitly saved theme wins outright
  if (valid(i.settingsTheme)) return i.settingsTheme;
  // 2. legacy settings.json (pre theme-string): honor the old isDark boolean
  if (typeof i.legacyIsDark === 'boolean') return i.legacyIsDark ? 'dark' : 'light';
  // 3. the theme already painted on <html> (avoids a flip on route nav / zen return)
  if (valid(i.appliedTheme)) return i.appliedTheme;
  // 4. legacy localStorage dark flag
  if (i.storedIsDark === 'true') return 'dark';
  if (i.storedIsDark === 'false') return 'light';
  // 5. OS preference, else the palette default
  return i.prefersDark ? 'dark' : i.defaultTheme;
}
