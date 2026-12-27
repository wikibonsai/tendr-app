/**
 * map a file path to its icon TYPE. The type name IS the vendored Material Icon
 * Theme icon (components/icons/filetype/<type>.svelte) so the tree shows the
 * same colored brand logos Cursor/VS Code do. Pure + testable; the node maps
 * type -> component.
 *
 * Tiers: markdown -> specific format/language (by ext) -> media category -> file
 */
import { twine } from '@wikibonsai/synth-core';

export type FileIconType =
  | 'markdown' | 'json' | 'yaml' | 'toml' | 'css' | 'document' | 'table'  // markup / data / config / text
  | 'image' | 'audio' | 'video' | 'pdf'                                    // media
  | 'typescript' | 'javascript' | 'python' | 'rust' | 'html' | 'svelte' | 'console'  // source
  | 'file';                                                                // generic fallback

/**
 * extension -> icon (matched before the media/getMediaType tier). Canvas is JSON
 * under the hood, so it borrows the json icon
 */
const EXT_ICON: Record<string, FileIconType> = {
  '.json': 'json', '.canvas': 'json',
  '.yaml': 'yaml', '.yml': 'yaml',
  '.toml': 'toml',
  '.css': 'css',
  '.txt': 'document',
  '.csv': 'table', '.tsv': 'table',
  '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.py': 'python',
  '.rs': 'rust',
  '.html': 'html', '.htm': 'html',
  '.svelte': 'svelte',
  '.sh': 'console', '.bash': 'console', '.zsh': 'console',
};

export function fileIconType(path: string): FileIconType {
  if (twine.isMarkdownFile(path)) return 'markdown';
  const byExt: FileIconType | undefined = EXT_ICON[twine.getFileExt(path)];
  if (byExt) return byExt;
  switch (twine.getMediaType(path)) {
    case 'image': return 'image';
    case 'audio': return 'audio';
    case 'video': return 'video';
    case 'pdf':   return 'pdf';
  }
  return 'file';
}
