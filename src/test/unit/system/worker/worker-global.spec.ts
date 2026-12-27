/**
 * the scan worker's `global` shim. @iarna/toml reads `global.Date` at module load, and
 * app.html's window shim never runs in a worker, so the worker dies on load without this
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';

describe('scan worker global shim', () => {

  afterEach(() => { vi.unstubAllGlobals(); });

  it('defines global where a worker has none', async () => {
    vi.stubGlobal('global', undefined);
    vi.resetModules();
    await import('$lib/system/worker/worker-global');
    expect((globalThis as unknown as { global: unknown }).global).toBe(globalThis);
  });

  it('runs before anything else the worker imports: imports evaluate in order', () => {
    const src: string = readFileSync(resolve('src/lib/system/worker/scan-worker.ts'), 'utf8');
    const first: string | undefined = src.split('\n').find((line: string): boolean => line.startsWith('import '));
    expect(first).toBe('import \'./worker-global\';');
  });

});
