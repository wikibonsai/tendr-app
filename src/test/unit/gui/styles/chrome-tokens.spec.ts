/**
 * Chrome token parity (classic vs islands).
 *
 * The window look is token-driven: app.css defines every `--chrome-*` token on
 * `:root` with its classic value, and the `html[data-look='islands']` block
 * overrides some of them. A token that only the islands block defines would be
 * undefined under classic (and render invalid); a token referenced anywhere but
 * defined nowhere is a typo. Both fail here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ROOT: string = process.cwd();
const LIB: string = resolve(ROOT, 'src/lib');
const APP_CSS: string = readFileSync(resolve(LIB, 'gui/styles/app.css'), 'utf8');

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full: string = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full, exts)); }
    else if (exts.some((e) => entry.name.endsWith(e))) { out.push(full); }
  }
  return out;
}

/** the body of the first rule whose selector line is exactly `opener` (up to its closing brace). */
function block(css: string, opener: string): string {
  const start: number = css.indexOf(opener);
  if (start < 0) throw new Error(`app.css has no block opening with: ${opener}`);
  const end: number = css.indexOf('\n}', start);
  return css.slice(start, end);
}

function definedTokens(body: string): Set<string> {
  return new Set<string>([...body.matchAll(/(--chrome-[\w-]+)\s*:/g)].map((m) => m[1]));
}

const classic: Set<string> = definedTokens(block(APP_CSS, ':root {'));
const islands: Set<string> = definedTokens(block(APP_CSS, "html[data-look='islands'] {"));

describe('chrome tokens', () => {

  it('classic (:root) defines chrome tokens', () => {
    expect(classic.size).toBeGreaterThan(0);
  });

  it('islands overrides at least one chrome token', () => {
    expect(islands.size).toBeGreaterThan(0);
  });

  it('every islands override has a classic default', () => {
    const missing: string[] = [...islands].filter((t) => !classic.has(t));
    expect(missing).toEqual([]);
  });

  it('every referenced chrome token is defined', () => {
    const undefinedRefs: string[] = [];
    for (const file of walk(LIB, ['.svelte', '.css'])) {
      for (const m of readFileSync(file, 'utf8').matchAll(/var\((--chrome-[\w-]+)/g)) {
        if (!classic.has(m[1])) undefinedRefs.push(`${m[1]} in ${file.slice(ROOT.length + 1)}`);
      }
    }
    expect(undefinedRefs).toEqual([]);
  });

  it('block() fails loudly when a block is missing', () => {
    expect(() => block(APP_CSS, 'html[data-look=\'nope\'] {')).toThrow(/no block opening/);
  });

});
