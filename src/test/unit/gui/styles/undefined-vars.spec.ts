/**
 * undefined-var guard. A FALLBACK-LESS `var(--wb-x)` must resolve to a token that is
 * actually DEFINED somewhere (the generated theme.css, app.css / base.css, or a
 * component's own scoped styles) — a bare reference to an undefined token renders
 * invalid/empty, which is how a typo or a half-finished rename (e.g. a stray
 * reference to a renamed token) silently breaks.
 *
 * Only no-fallback refs are checked: `var(--wb-x, <fallback>)` is an intentional
 * OPTIONAL — a dynamic token (`--wb-reftype-<slug>`, injected per reftype) or an
 * optional surface (`--wb-node-media-band`) that gracefully degrades to its fallback.
 * Scoped to the `--wb-*` namespace; non-wb vars (`--hover-doctype`, `--focus-angle`,
 * `--sigil-color`, `--atomic-*`) are out of scope. A fallback-less `--wb-*` var set
 * ONLY at runtime via JS goes in RUNTIME_ALLOWLIST below
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ROOT: string = process.cwd();
const LIB: string = resolve(ROOT, 'src/lib');
/** the generated palette tokens the app imports (chrome + --wb-syntax-*) */
const THEME_CSS: string = resolve(ROOT, 'node_modules/@wikibonsai/hue-styles/theme/theme.css');

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full: string = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full, exts)); }
    else if (exts.some((e) => entry.name.endsWith(e))) { out.push(full); }
  }
  return out;
}

/** --wb-* tokens DEFINED (`--wb-x:`), across the palette + every app stylesheet/component */
function collectDefined(): Set<string> {
  const defined: Set<string> = new Set<string>();
  const files: string[] = [THEME_CSS, ...walk(LIB, ['.svelte', '.css'])];
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(/(--wb-[\w-]+)\s*:/g)) {
      defined.add(m[1]);
    }
  }
  return defined;
}

/**
 * --wb-* tokens referenced with NO fallback (`var(--wb-x)` closed directly by `)`),
 * mapped to the files that reference them. `var(--wb-x, …)` is skipped (intentional
 * optional). The `\s*\)` tail is what excludes a fallback (a `,` would precede it)
 */
function collectReferenced(): Map<string, string[]> {
  const refs: Map<string, string[]> = new Map<string, string[]>();
  for (const file of walk(LIB, ['.svelte', '.ts', '.css'])) {
    for (const m of readFileSync(file, 'utf8').matchAll(/var\(\s*(--wb-[\w-]+)\s*\)/g)) {
      const where: string[] = refs.get(m[1]) ?? [];
      where.push(file.replace(ROOT + '/', ''));
      refs.set(m[1], where);
    }
  }
  return refs;
}

/** --wb-* vars written ONLY at runtime via JS (never declared in a stylesheet) */
const RUNTIME_ALLOWLIST: Set<string> = new Set<string>([]);

describe('undefined-var guard — every referenced --wb-* token is defined', () => {

  it('no --wb-* var is referenced without a definition (css) or an allowlist entry', () => {
    const defined: Set<string> = collectDefined();
    const referenced: Map<string, string[]> = collectReferenced();
    const undefinedRefs: string[] = [...referenced.entries()]
      .filter(([token]) => !defined.has(token) && !RUNTIME_ALLOWLIST.has(token))
      .map(([token, files]) => `${token}  (in ${files.slice(0, 3).join(', ')}${files.length > 3 ? ', …' : ''})`);
    expect(undefinedRefs, `undefined --wb-* references:\n${undefinedRefs.join('\n')}`).toEqual([]);
  });

});
