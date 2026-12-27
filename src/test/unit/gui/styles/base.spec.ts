import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

/**
 * regression guards for the base styles and the 3d graph's three. A base layer
 * (Preflight) rented from the Tailwind Play CDN dies in the packaged webview and
 * drops the styles; a window.THREE guard skews the graph's three. These can't
 * render the app, but fail the instant any leg of the contract is undone
 */

const here: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../lib/gui/styles'); // src/lib/gui/styles
const read = (rel: string): string => readFileSync(resolve(here, rel), 'utf8');

describe('base-styles + graph-three contract (regression guards)', () => {

  it('app.html does NOT load Tailwind from a CDN (it dies in the webview → base layer vanishes)', () => {
    // strip HTML comments first — app.html keeps a warning comment that
    // deliberately names the url; we only care about a LIVE reference to it.
    const html: string = read('../../../app.html').replace(/<!--[\s\S]*?-->/g, '');
    expect(html).not.toMatch(/cdn\.tailwindcss\.com/);
  });

  it('base.css is imported FIRST in +layout.svelte (Preflight must cascade UNDER app chrome)', () => {
    const layout: string = read('../../../routes/+layout.svelte');
    const cssImports: string[] = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((m) => m[1]);
    expect(cssImports.length).toBeGreaterThan(0);
    expect(cssImports[0]).toMatch(/\/base\.css$/);
  });

  it('base.css carries the vendored Preflight essentials (the base reset must not be gutted)', () => {
    const base: string = read('./base.css');
    expect(base).toMatch(/box-sizing:\s*border-box/);       // 1. the reset itself
    expect(base).toMatch(/body\s*\{[\s\S]*?margin:\s*0/);    // 2. no body-margin gutter/overflow
    expect(base).toMatch(/font-family:\s*'Open Sans'/);      // 3. base UI font actually applied
    expect(base).toMatch(/font-family:\s*inherit/);          // 4. form controls inherit the font
  });

  it('the graph loader does NOT reinstall a window.THREE guard (skews treehouze r150 vs the app three)', () => {
    const register: string = read('../tools/register.ts');
    expect(register).not.toMatch(/defineProperty\(\s*window\s*,\s*['"]THREE['"]/);
  });

});
