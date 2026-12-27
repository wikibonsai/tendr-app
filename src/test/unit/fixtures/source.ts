/**
 * a project file's text, for specs that pin what a stylesheet or component declares.
 * vitest serves a .css import as an empty module, and the import-resolution spec reads
 * every `$lib/...` import as a file path, so the read goes through node:fs
 */
import { vi } from 'vitest';

interface SourceReader {
  readFileSync(path: string, encoding: 'utf8'): string;
}

const fs: SourceReader = await vi.importActual<SourceReader>('node:fs');

/** the text of `path`, relative to the project root, where vitest runs */
export function readSource(path: string): string {
  return fs.readFileSync(path, 'utf8');
}
