/**
 * the app's ParseBackend — fulfills the parse-compute port (system/env) with the
 * Web-Worker client (parse-worker) + its main-thread fallback.
 *
 * The `import()` is kept LAZY on purpose: the worker chunk (and its scan-worker.ts
 * URL) isn't pulled until the first scan actually parses. The env declares the port
 * and the host loads the worker, so the assembly stays worker-agnostic
 */

import type { ParseBackend } from '../env';

export const workerParseBackend: ParseBackend = {
  async parseFiles(files) {
    const { parseFilesAsync } = await import('$lib/system/worker/parse-worker');
    return parseFilesAsync(files);
  },
};
