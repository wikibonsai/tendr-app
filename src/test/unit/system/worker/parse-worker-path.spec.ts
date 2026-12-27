/**
 * tests for the parse-worker client's WORKER path. Sibling parse-worker.spec.ts
 * covers the main-thread fallback (jsdom has no Worker); here a stubbed Worker
 * drives the real protocol: message resolution, instance reuse, onerror fallback,
 * the 30s timeout fallback, and a throwing constructor.
 *
 * The module caches its Worker instance at module scope, so each test imports a
 * FRESH module (vi.resetModules + dynamic import) to control the cache
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { myco } from '@wikibonsai/synth-core';
import type { LogEntry } from '$lib/system/logger';

const FILES: Record<string, string> = {
  '/vault/alpha.md': ': title :: Alpha\n'
                   + '\n'
                   + 'See [[beta]].',
  '/vault/beta.md': ': title :: Beta\n'
                  + '\n'
                  + 'Back to [[alpha]].',
};

/**
 * a controllable Worker double — tests drive onmessage/onerror by hand, and it can
 * simply never respond (timeout tier), so the mock CAN fail in every way the real
 * one can
 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onerror: ((err: unknown) => void) | null = null;
  public posted: unknown[] = [];
  constructor(public url: URL, public opts: unknown) {
    FakeWorker.instances.push(this);
  }
  postMessage(msg: unknown): void {
    this.posted.push(msg);
  }
}

/** the fresh module logs to a fresh logger: read that one's buffer */
async function freshModule() {
  vi.resetModules();
  const worker = await import('$lib/system/worker/parse-worker');
  const logger = await import('$lib/system/logger');
  return { ...worker, warned: (): unknown[][] => logger.getLogEntries()
    .filter((e: LogEntry): boolean => e.level === 'warn' && e.tag === '[scan]')
    .map((e: LogEntry): unknown[] => e.args) };
}

describe('parseFilesAsync — worker path', () => {

  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('resolves with the worker-parsed payload (not the fallback) on parse-complete', async () => {
    const { parseFilesAsync } = await freshModule();
    const sentinel: myco.mkdn.ParseAllResult = {
      data: { '/w.md': { uri: '/w.md', name: 'from-worker', title: '', fragments: [], refs: [], attrs: {} } },
      errors: [{ uri: '/w.md', rule: 'attr-caml', message: 'bad caml' }],
    };

    const pending: Promise<myco.mkdn.ParseAllResult> = parseFilesAsync(FILES);
    const w: FakeWorker = FakeWorker.instances[0];
    expect(w.posted[0]).toEqual({ type: 'parse-files', files: FILES });

    w.onmessage!({ data: { type: 'parse-complete', parsed: sentinel } });

    await expect(pending).resolves.toBe(sentinel); // worker payload, untouched
  });

  it('reuses one shared worker across calls', async () => {
    const { parseFilesAsync } = await freshModule();
    const first: Promise<unknown> = parseFilesAsync(FILES);
    FakeWorker.instances[0].onmessage!({ data: { type: 'parse-complete', parsed: { data: {}, errors: [] } } });
    await first;

    const second: Promise<unknown> = parseFilesAsync(FILES);
    FakeWorker.instances[0].onmessage!({ data: { type: 'parse-complete', parsed: { data: {}, errors: [] } } });
    await second;

    expect(FakeWorker.instances).toHaveLength(1);
  });

  // failure tier

  it('falls back to a REAL main-thread parse when the worker errors', async () => {
    const { parseFilesAsync, warned } = await freshModule();

    const pending: Promise<myco.mkdn.ParseAllResult> = parseFilesAsync(FILES);
    FakeWorker.instances[0].onerror!(new Error('worker crashed'));

    const result: myco.mkdn.ParseAllResult = await pending;
    expect(result.data['/vault/alpha.md'].title).toBe('Alpha'); // actually parsed, not empty
    expect(warned()).toContainEqual(['worker error, falling back to main thread:', expect.any(Error)]);
  });

  it('falls back after the 30s timeout when the worker never responds', async () => {
    vi.useFakeTimers();
    const { parseFilesAsync, warned } = await freshModule();

    const pending: Promise<myco.mkdn.ParseAllResult> = parseFilesAsync(FILES);
    expect(FakeWorker.instances[0].posted).toHaveLength(1); // the worker just hangs

    await vi.advanceTimersByTimeAsync(30_000);

    const result: myco.mkdn.ParseAllResult = await pending;
    expect(result.data['/vault/alpha.md'].title).toBe('Alpha');
    expect(warned()).toContainEqual(['worker timeout, falling back to main thread']);
  });

  it('falls back when the Worker constructor itself throws', async () => {
    vi.stubGlobal('Worker', class {
      constructor() { throw new Error('Worker unavailable'); }
    });
    const { parseFilesAsync } = await freshModule();

    const result: myco.mkdn.ParseAllResult = await parseFilesAsync(FILES);
    expect(result.data['/vault/beta.md'].title).toBe('Beta');
  });

  // suspected bug: onmessage clears the fallback timeout BEFORE checking the message
  // type — a stray non-'parse-complete' message therefore disarms the safety net and
  // the promise never settles (neither worker result nor fallback). Today only
  // scan-worker posts (and only parse-complete), but the hang is one protocol-drift
  // away. Not forced here: pinning it would mean asserting a forever-pending promise.
  it.todo('a non-parse-complete message must not disarm the timeout fallback (hang)');

});
