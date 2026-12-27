/**
 * Main tab colors under each look.
 *
 * The active tab paints the file content's surface, so the eye ties the highlighted
 * tab to the content it shows; inactive tabs paint the recessed tab surface. A look
 * (classic, islands) changes a tab's shape, never its colors.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface CssRule {
  selector: string;
  body: string;
}

const TAB_SVELTE: string = readFileSync(
  resolve(process.cwd(), 'src/lib/gui/multiplex/view/ViewTabMain.svelte'),
  'utf8',
);

/** every rule in the component's style block: its selector and its declarations, comments dropped */
function rules(svelte: string): CssRule[] {
  const style: string = svelte.slice(svelte.indexOf('<style>') + '<style>'.length, svelte.indexOf('</style>'));
  const css: string = style.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m: RegExpMatchArray): CssRule => ({
    selector: m[1].trim(),
    body: m[2],
  }));
}

/** the value a rule declares for `prop`, or null when it declares none */
function declared(rule: CssRule, prop: string): string | null {
  const m: RegExpMatchArray | null = rule.body.match(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
}

const TAB_RULES: CssRule[] = rules(TAB_SVELTE);

describe('tab colors', () => {

  const testBackground = (selector: string, expd: string) => (): void => {
    const rule: CssRule | undefined = TAB_RULES.find((r: CssRule): boolean => r.selector === selector);
    expect(rule, `no rule for ${selector}`).toBeDefined();
    expect(declared(rule!, 'background-color')).toBe(expd);
  };

  it('the active tab paints the file content surface', testBackground('.tab.active', 'var(--wb-editor-content-bg)'));

  it('an inactive tab paints the recessed tab surface', testBackground('.tab', 'var(--tab-inactive-bg)'));

  it('no look sets a tab color', () => {
    const lookTabRules: CssRule[] = TAB_RULES.filter((r: CssRule): boolean => {
      return r.selector.includes('data-look') && /\.tab(?![\w-])/.test(r.selector);
    });
    expect(lookTabRules.length).toBeGreaterThan(0);
    const colored: CssRule[] = lookTabRules.filter((r: CssRule): boolean => {
      return declared(r, 'background-color') !== null || declared(r, 'background') !== null;
    });
    expect(colored.map((r: CssRule): string => r.selector)).toEqual([]);
  });

});
