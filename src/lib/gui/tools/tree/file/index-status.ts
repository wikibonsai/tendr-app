/**
 * presentational decision for the file tree's index status (FileTreeStatus: the badge on the
 * vault row and its popover). Pure so it's unit testable without rendering Svelte. A refused
 * index counts the files that share a filename and lists each shared filename with its paths,
 * so the user can reveal and fix each copy; a failed build is one error with its own message;
 * a clean index shows nothing (null)
 */

import * as synthesis from '@wikibonsai/synth-core';
import type { CaudexCore } from '@wikibonsai/synth-core';

/** one shared filename with its uris, as caudex lists it */
type Duplicate = ReturnType<CaudexCore['duplicates']>[number];

export interface DuplicatePath {
  uri: string;
  /** the path relative to the vault root */
  label: string;
}

export interface DuplicateView {
  filename: string;
  paths: DuplicatePath[];
}

export interface IndexStatusView {
  /** the files that share a filename; null for a failed build, which shows the sigil alone */
  count: number | null;
  /** the badge's accessible name: the count in words, and what a click opens */
  label: string;
  intro: string;
  duplicates: DuplicateView[];
  outro: string;
  /** a failed build's message, when there are no duplicates to list */
  detail: string;
}

export function indexStatusView(
  error: string | null,
  duplicates: readonly Duplicate[],
  rootPath: string,
): IndexStatusView | null {
  if (duplicates.length > 0) {
    const prefix: string = rootPath.endsWith('/') ? rootPath : `${rootPath}/`;
    const count: number = duplicates.reduce((n: number, d: Duplicate): number => n + d.uris.length, 0);
    return {
      count,
      label: `${count} files share a filename: open the index log`,
      intro: synthesis.DUPLICATE_FILENAMES.why,
      duplicates: duplicates.map((d: Duplicate): DuplicateView => ({
        filename: d.filename,
        paths: d.uris.map((uri: string): DuplicatePath => ({
          uri,
          label: uri.startsWith(prefix) ? uri.slice(prefix.length) : uri,
        })),
      })),
      outro: synthesis.DUPLICATE_FILENAMES.fix,
      detail: '',
    };
  }
  if (error) {
    return { count: null, label: 'the index build failed: open the index log', intro: '', duplicates: [], outro: '', detail: error };
  }
  return null;
}

/** every copy of every shared filename: the rows the file tree borders */
export function duplicateUris(duplicates: readonly Duplicate[]): Set<string> {
  return new Set(duplicates.flatMap((d: Duplicate): readonly string[] => d.uris));
}
