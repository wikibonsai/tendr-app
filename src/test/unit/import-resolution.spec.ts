import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * every `$lib/...` import in src/ must resolve to a real file. Vitest only
 * compiles what specs import, so a dangling import in a route or widget
 * (e.g. a botched find-replace) sails through the suite and crashes the
 * DEV SERVER instead — the "tests green, app won't boot" hole. This walks the
 * whole tree so the suite catches it first
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IMPORT_RE = /from\s+['"](\$lib\/[^'"]+)['"]/g;
const RESOLVES = ['.ts', '.svelte', '/index.ts', '', '.svelte.ts', '.json'];

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const abs: string = path.join(dir, entry.name);
    if (entry.isDirectory()) { yield* walk(abs); }
    else if (/\.(ts|svelte)$/.test(entry.name)) { yield abs; }
  }
}

describe('import resolution (whole tree — routes and widgets included)', () => {

  it('every $lib import points at a real file', () => {
    const dangling: string[] = [];
    for (const file of walk(SRC)) {
      const content: string = fs.readFileSync(file, 'utf8');
      for (const m of content.matchAll(IMPORT_RE)) {
        const target: string = m[1].replace('$lib', path.join(SRC, 'lib'));
        if (!RESOLVES.some((ext) => fs.existsSync(target + ext))) {
          dangling.push(`${path.relative(SRC, file)} -> ${m[1]}`);
        }
      }
    }
    expect(dangling).toEqual([]);
  });

});
