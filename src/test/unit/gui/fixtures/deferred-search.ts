/** a cmd.search stub whose answers the spec settles by hand, in any order, resolved or rejected */
import { vi, type Mock } from 'vitest';
import type { kernel } from '@wikibonsai/synth-core';

type SearchAnswer = kernel.CmdReturns<'search'>;
type SearchFile = SearchAnswer['files'][number];

export interface PendingSearch {
  resolve: (answer: SearchAnswer) => void;
  reject: (error: Error) => void;
}

export interface DeferredSearch {
  search: Mock<(query: string, opts?: kernel.CmdArgs<'search'>[1]) => Promise<SearchAnswer>>;
  pending: PendingSearch[];
}

export function deferredSearch(): DeferredSearch {
  const pending: PendingSearch[] = [];
  const search: DeferredSearch['search'] = vi.fn((): Promise<SearchAnswer> =>
                                                   new Promise<SearchAnswer>((resolve, reject): void => { pending.push({ resolve, reject }); })
                                                 );
  return { search, pending };
}

export function answerOf(files: SearchFile[], errors: string[] = []): SearchAnswer {
  return { query: '', hits: [], files, errors };
}

/** a file with one body match on its first line */
export function bodyHit(filename: string, lineText: string): SearchFile {
  return {
    uri: `/vault/${filename}`,
    name: filename,
    score: 1,
    matches: [{ line: 0, lineText, spans: [{ col: 0, length: 1 }] }],
  };
}

/** a file that matched on its name alone: no body lines */
export function filenameHit(filename: string): SearchFile {
  return { uri: `/vault/${filename}`, name: filename, score: 1, matches: [] };
}
