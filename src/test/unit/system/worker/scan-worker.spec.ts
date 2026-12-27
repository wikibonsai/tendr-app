/**
 * tests for the scan worker: it parses the posted texts and posts back parseAll's whole
 * result, so a text's parse errors reach the main thread beside the Docs
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { myco } from '@wikibonsai/synth-core';

import type { ScanWorkerResponse } from '$lib/system/worker/scan-worker';

const FILES: Record<string, string> = {
  '/vault/alpha.md': ': title :: Alpha\n'
                   + '\n'
                   + 'See [[beta]].',
  '/vault/broken.md': '---\n'
                    + 'title: [unclosed\n'
                    + '---\n'
                    + '\n'
                    + 'body',
};

/** a fresh worker module in this scope: post hands its handler a message, posted is what it sent back */
async function load(): Promise<{ post: (data: unknown) => void; posted: unknown[] }> {
  const posted: unknown[] = [];
  vi.spyOn(self, 'postMessage').mockImplementation((msg: unknown): void => { posted.push(msg); });
  vi.resetModules();
  await import('$lib/system/worker/scan-worker');
  const handler: (event: MessageEvent) => void = self.onmessage as (event: MessageEvent) => void;
  return { post: (data: unknown): void => handler({ data } as MessageEvent), posted };
}

afterEach(() => {
  vi.restoreAllMocks();
  self.onmessage = null;
});

describe('scan worker', () => {

  it('posts every Doc and every parse error back in one message', async () => {
    const { post, posted } = await load();
    post({ type: 'parse-files', files: FILES });
    expect(posted).toHaveLength(1);
    const response: ScanWorkerResponse = posted[0] as ScanWorkerResponse;
    expect(response.type).toBe('parse-complete');
    expect(Object.keys(response.parsed.data)).toEqual(['/vault/alpha.md', '/vault/broken.md']);
    expect(response.parsed.data['/vault/alpha.md'].title).toBe('Alpha');
    expect(response.parsed.errors).toEqual([expect.objectContaining({ uri: '/vault/broken.md', rule: myco.mkdn.PARSE_RULE.ATTR_YAML })]);
  });

  it('posts nothing for a message of another type', async () => {
    const { post, posted } = await load();
    post({ type: 'unknown', files: FILES });
    expect(posted).toEqual([]);
  });

});
