/**
 * tests for the parse-worker client: the worker path, and the main-thread fallback when
 * the worker cannot be created or fails. Every fallback says why in the log
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { myco } from '@wikibonsai/synth-core';

const logMock = vi.hoisted(() => ({ warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock('$lib/system/logger', () => ({ log: { scope: () => logMock } }));

type ParseWorker = typeof import('$lib/system/worker/parse-worker');

const FILES: Record<string, string> = {
  '/vault/alpha.md': ': title :: Alpha\n'
                   + '\n'
                   + 'See [[beta]].',
  '/vault/beta.md': ': title :: Beta\n'
                  + '\n'
                  + 'Back to [[alpha]].',
};

/** a text whose yaml attrs do not read: its Doc still parses, and the error comes back beside it */
const BROKEN: Record<string, string> = {
  '/vault/broken.md': '---\n'
                    + 'title: [unclosed\n'
                    + '---\n'
                    + '\n'
                    + 'body',
};

/** a fresh module per test: the client keeps one shared worker */
async function load(): Promise<ParseWorker> {
  vi.resetModules();
  return import('$lib/system/worker/parse-worker');
}

/** a Worker stand-in that answers each post with `reply` */
function stubWorker(reply: (w: FakeWorker) => void): void {
  vi.stubGlobal('Worker', class extends FakeWorker {
    postMessage(): void {
      reply(this);
    }
  });
}

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(): void {}
}

beforeEach(() => {
  Object.values(logMock).forEach((fn: ReturnType<typeof vi.fn>) => fn.mockClear());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseFilesFallback', () => {

  it('parses all files on the main thread', async () => {
    const { parseFilesFallback } = await load();
    const result: myco.mkdn.ParseAllResult = parseFilesFallback(FILES);
    expect(Object.keys(result.data)).toHaveLength(2);
    expect(result.data['/vault/alpha.md'].name).toBe('alpha');
    expect(result.data['/vault/alpha.md'].title).toBe('Alpha');
    expect(result.data['/vault/beta.md'].name).toBe('beta');
    expect(result.errors).toEqual([]);
  });

  it('FAILURE: attrs that do not read come back on errors, and the Doc still parses', async () => {
    const { parseFilesFallback } = await load();
    const result: myco.mkdn.ParseAllResult = parseFilesFallback({ ...FILES, ...BROKEN });
    expect(result.data['/vault/broken.md'].name).toBe('broken');
    expect(result.errors).toEqual([{
      uri: '/vault/broken.md',
      rule: myco.mkdn.PARSE_RULE.ATTR_YAML,
      message: expect.stringContaining('flow collection'),
    }]);
  });

});

describe('parseFilesAsync', () => {

  it('returns what the worker parsed, errors too', async () => {
    const parsed: myco.mkdn.ParseAllResult = {
      data: { '/vault/alpha.md': { uri: '/vault/alpha.md', name: 'from-worker', title: '', fragments: [], refs: [], attrs: {} } },
      errors: [{ uri: '/vault/alpha.md', rule: myco.mkdn.PARSE_RULE.ATTR_CAML, message: 'bad caml' }],
    };
    stubWorker((w: FakeWorker) => w.onmessage?.({ data: { type: 'parse-complete', parsed } } as MessageEvent));
    const { parseFilesAsync } = await load();
    expect(await parseFilesAsync(FILES)).toBe(parsed);
    expect(logMock.warn).not.toHaveBeenCalled();
  });

  it('FAILURE: the worker cannot be created → main thread, and the log says why', async () => {
    vi.stubGlobal('Worker', class {
      constructor() {
        throw new Error('workers blocked');
      }
    });
    const { parseFilesAsync } = await load();
    const result: myco.mkdn.ParseAllResult = await parseFilesAsync(FILES);
    expect(Object.keys(result.data)).toHaveLength(2);
    expect(result.data['/vault/alpha.md'].name).toBe('alpha');
    expect(logMock.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'workers blocked' }));
  });

  it('FAILURE: a worker that cannot be created is reported once, not on every parse', async () => {
    vi.stubGlobal('Worker', class {
      constructor() {
        throw new Error('workers blocked');
      }
    });
    const { parseFilesAsync } = await load();
    await parseFilesAsync(FILES);
    await parseFilesAsync(FILES);
    expect(logMock.warn).toHaveBeenCalledTimes(1);
  });

  it('FAILURE: the main-thread fallback keeps parse errors too', async () => {
    stubWorker((w: FakeWorker) => w.onerror?.({ message: 'worker crashed' } as ErrorEvent));
    const { parseFilesAsync } = await load();
    const result: myco.mkdn.ParseAllResult = await parseFilesAsync({ ...FILES, ...BROKEN });
    expect(result.errors).toEqual([expect.objectContaining({ uri: '/vault/broken.md', rule: myco.mkdn.PARSE_RULE.ATTR_YAML })]);
  });

  it('FAILURE: the worker errors → main thread, and the log says why', async () => {
    stubWorker((w: FakeWorker) => w.onerror?.({ message: 'worker crashed' } as ErrorEvent));
    const { parseFilesAsync } = await load();
    const result: myco.mkdn.ParseAllResult = await parseFilesAsync(FILES);
    expect(result.data['/vault/beta.md'].name).toBe('beta');
    expect(logMock.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'worker crashed' }));
  });

});
