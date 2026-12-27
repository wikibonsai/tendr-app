/**
 * worker client — offloads bulk file parsing to a Web Worker.
 *
 * Falls back to main-thread parsing if the Worker can't be created
 * (test env, SSR) or if it times out / errors.
 *
 * Pure TS — no framework imports
 */

import { myco } from '@wikibonsai/synth-core';

import { log } from '$lib/system/logger';
import type { ScanWorkerResponse } from './scan-worker';

const plog = log.scope('scan');

const WORKER_TIMEOUT_MS: number = 30_000;

/** parse files on the main thread (synchronous fallback) */
export function parseFilesFallback(
  files: Record<string, string>,
): myco.mkdn.ParseAllResult {
  return myco.mkdn.parseAll(files);
}

/** shared worker instance — reused across calls, lazily created */
let worker: Worker | null = null;
/** a worker that cannot be created stays that way: report it once */
let reportedNoWorker: boolean = false;

/**
 * parse files via Web Worker with main-thread fallback.
 *
 * Creates a single shared worker on first call. Falls back to
 * synchronous parsing if the worker can't be created, errors,
 * or exceeds the timeout
 */
export function parseFilesAsync(
  files: Record<string, string>,
): Promise<myco.mkdn.ParseAllResult> {
  return new Promise((resolve) => {
    try {
      if (!worker) {
        worker = new Worker(
          new URL('./scan-worker.ts', import.meta.url),
          { type: 'module' },
        );
      }

      const timeout: ReturnType<typeof setTimeout> = setTimeout(() => {
        plog.warn('worker timeout, falling back to main thread');
        resolve(parseFilesFallback(files));
      }, WORKER_TIMEOUT_MS);

      worker.onmessage = (event: MessageEvent<ScanWorkerResponse>) => {
        clearTimeout(timeout);
        if (event.data.type === 'parse-complete') {
          resolve(event.data.parsed);
        }
      };

      worker.onerror = (err) => {
        clearTimeout(timeout);
        plog.warn('worker error, falling back to main thread:', err);
        resolve(parseFilesFallback(files));
      };

      worker.postMessage({ type: 'parse-files', files });
    } catch (e: unknown) {
      if (!reportedNoWorker) {
        reportedNoWorker = true;
        plog.warn('worker could not be created, parsing on the main thread:', e);
      }
      resolve(parseFilesFallback(files));
    }
  });
}
