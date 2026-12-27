/**
 * tests for workerParseBackend — the app's fulfillment of the parse-compute port
 * (system/env ParseBackend). It lazy-imports the worker client and delegates, so
 * the contract to pin is thin but load-bearing: args pass through untouched, the
 * result comes back untouched, and a parse failure PROPAGATES (the port must not
 * swallow — the caller owns the fallback policy)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { myco } from '@wikibonsai/synth-core';

const { parseFilesAsyncMock } = vi.hoisted(() => ({
  parseFilesAsyncMock: vi.fn(),
}));

// intercepts the backend's LAZY `import('$lib/system/worker/parse-worker')`
vi.mock('$lib/system/worker/parse-worker', () => ({
  parseFilesAsync: parseFilesAsyncMock,
}));

import { workerParseBackend } from '$lib/system/worker/parse-backend';

const FILES: Record<string, string> = { '/vault/a.md': '# a' };

describe('workerParseBackend.parseFiles', () => {

  beforeEach(() => parseFilesAsyncMock.mockReset());

  it('delegates to the worker client and returns its result untouched, errors too', async () => {
    const parsed: myco.mkdn.ParseAllResult = {
      data: { '/vault/a.md': { uri: '/vault/a.md', name: 'a', title: 'a', fragments: [], refs: [], attrs: {} } },
      errors: [{ uri: '/vault/a.md', rule: 'attr-caml', message: 'bad caml' }],
    };
    parseFilesAsyncMock.mockResolvedValueOnce(parsed);

    const result = await workerParseBackend.parseFiles(FILES);

    expect(result).toBe(parsed);
    expect(parseFilesAsyncMock).toHaveBeenCalledExactlyOnceWith(FILES);
  });

  // failure tier

  it('PROPAGATES a parse rejection to the caller (no swallow at the port)', async () => {
    parseFilesAsyncMock.mockRejectedValueOnce(new Error('parse exploded'));
    await expect(workerParseBackend.parseFiles(FILES)).rejects.toThrow(/parse exploded/);
  });

});
