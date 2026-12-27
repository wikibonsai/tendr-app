/**
 * theme parity — every theme in the hue-styles palette is complete + self-consistent.
 * Catches a newly-added theme that forgets a syntax token, mislabels itself, or names a
 * non-existent chrome base, and pins the invalid(dead-ref) vs error(danger) colors as
 * DISTINCT in every theme
 */
import { describe, it, expect } from 'vitest';
import palette from '@wikibonsai/hue-styles/palette.json';

const SYNTAX_KEYS: string[] = [
  'wiki', 'caml-key', 'caml-val', 'bracket', 'invalid', 'heading', 'em', 'strike',
  'error', 'url', 'code', 'code-bg', 'highlight', 'tag', 'tag-bg',
];

interface ThemeMeta {
  label: string;
  icon: string;
  dark: boolean;
  base?: string;
  colors: Record<string, string>;
  chrome?: Record<string, string>;
}

const themes: Record<string, ThemeMeta> = palette.themes as Record<string, ThemeMeta>;
const defaultId: string = palette.default as string;

describe('theme parity — every theme is complete + self-consistent', () => {

  for (const [id, theme] of Object.entries(themes)) {

    it(`${id}: declares label / icon / dark (the picker reads these)`, () => {
      expect(typeof theme.label).toBe('string');
      expect(theme.label.length).toBeGreaterThan(0);
      expect(typeof theme.icon).toBe('string');
      expect(theme.icon.length).toBeGreaterThan(0);
      expect(typeof theme.dark).toBe('boolean');
    });

    it(`${id}: defines every syntax color token`, () => {
      const keys: string[] = Object.keys(theme.colors ?? {});
      for (const k of SYNTAX_KEYS) {
        expect(keys, `${id} missing syntax color '${k}'`).toContain(k);
      }
    });

    if (id !== defaultId) {
      it(`${id}: its chrome base (if any) names an existing theme`, () => {
        if (theme.base) {
          expect(Object.keys(themes), `${id} base '${theme.base}' is not a theme`).toContain(theme.base);
        }
      });
    }
  }

  it('invalid (dead-ref, grey) and error (danger, red) are DISTINCT in every theme', () => {
    for (const [id, theme] of Object.entries(themes)) {
      expect(theme.colors.invalid, `${id}: invalid must differ from error`).not.toBe(theme.colors.error);
    }
  });

});
