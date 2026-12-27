/**
 * theme.css is in sync with palette.json.
 *
 * theme.css is GENERATED (`node theme/gen-theme.mjs`) from palette.json and then
 * hand-synced into the app's node_modules copy. Two easy ways to drift: edit the
 * palette but forget to regen, or regen but forget to sync the copy the app actually
 * loads. This asserts the consumed theme.css carries each theme's syntax colors
 * verbatim — it fails the instant the generated/synced css lags the palette
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import palette from '@wikibonsai/hue-styles/palette.json';

const SYNTAX_KEYS: string[] = [
  'wiki', 'caml-key', 'caml-val', 'bracket', 'invalid', 'heading', 'em', 'strike',
  'error', 'url', 'code', 'code-bg', 'highlight', 'tag', 'tag-bg',
];

/** the theme.css the app actually imports (the hand-placed copy, not the source) */
const css: string = readFileSync(
  resolve(process.cwd(), 'node_modules/@wikibonsai/hue-styles/theme/theme.css'), 'utf8',
);

const themes: Record<string, { colors: Record<string, string> }> = palette.themes as Record<string, { colors: Record<string, string> }>;
const defaultId: string = palette.default as string;

/**
 * the generated block for a theme: `:root { … }` for the default, else `[data-theme='id'] { … }`
 */
function themeBlock(id: string): string {
  const opener: string = id === defaultId ? ':root {' : `[data-theme='${id}'] {`;
  const at: number = css.indexOf(opener);
  if (at === -1) { return ''; }
  const open: number = css.indexOf('{', at);
  const close: number = css.indexOf('}', open);
  return css.slice(open, close + 1);
}

describe('theme.css reflects palette.json (regen + resync guard)', () => {

  for (const [id, theme] of Object.entries(themes)) {
    it(`${id}: theme.css carries its syntax colors verbatim`, () => {
      const block: string = themeBlock(id);
      expect(block, `no theme block for '${id}' in theme.css — stale? run gen-theme + resync`).not.toBe('');
      for (const k of SYNTAX_KEYS) {
        expect(block, `--wb-syntax-${k} missing/stale for '${id}' (expected ${theme.colors[k]})`)
          .toContain(`--wb-syntax-${k}: ${theme.colors[k]};`);
      }
    });
  }

});
