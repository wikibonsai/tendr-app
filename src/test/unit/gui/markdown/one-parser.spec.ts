/**
 * the app renders markdown with one parser: markdown-it (gui/markdown/markdownit-setup).
 * The preview pane, the live editor widgets and the hover card share its render path
 * (tools/editor/preview/render), so a fix to resolving, embedding or sanitizing lands on
 * every surface at once
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, type Dirent } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join, relative } from 'node:path';

const root: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e: Dirent): string[] => {
    const path: string = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(ts|svelte)$/.test(e.name) ? [path] : [];
  });
}

describe('gui/markdown: one parser', () => {

  it('nothing in the app imports marked or its wikibonsai plugins', () => {
    const importers: string[] = [...sources(resolve(root, 'src/lib')), ...sources(resolve(root, 'src/routes'))]
      .filter((path: string): boolean => /from\s+['"](marked|@wikibonsai\/marked-[\w-]+)['"]/.test(readFileSync(path, 'utf8')))
      .map((path: string): string => relative(root, path));
    expect(importers).toEqual([]);
  });

  it('the marked setup and the marked hover renderer are gone', () => {
    expect(existsSync(resolve(root, 'src/lib/gui/markdown/marked-setup.ts'))).toBe(false);
    expect(existsSync(resolve(root, 'src/lib/gui/markdown/preview-html.ts'))).toBe(false);
  });

  it('package.json lists neither marked nor its wikibonsai plugins', () => {
    const manifest: string = readFileSync(resolve(root, 'package.json'), 'utf8');
    const pkg: Record<string, Record<string, string>> = JSON.parse(manifest);
    const named: string[] = ['dependencies', 'devDependencies', 'resolutions']
      .flatMap((field: string): string[] => Object.keys(pkg[field] ?? {}))
      .filter((name: string): boolean => /^(marked|@wikibonsai\/marked-[\w-]+)$/.test(name));
    expect(named).toEqual([]);
  });

  it('the vite prebundle list names no marked package', () => {
    const config: string = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
    expect(config).not.toMatch(/['"](@wikibonsai\/)?marked(-[\w-]+)?['"]/);
  });

  it('the hover card renders through the preview render path', () => {
    const hover: string = readFileSync(resolve(root, 'src/lib/gui/components/widget/HoverPreview.svelte'), 'utf8');
    expect(hover).toMatch(/from\s+['"]\$lib\/gui\/tools\/editor\/preview\/render['"]/);
  });

});
