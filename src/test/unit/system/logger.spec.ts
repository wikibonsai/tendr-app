import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatLogArg, log, setLogLevel, setPerfMode, getLogEntries, clearLog, subscribeLog } from '$lib/system/logger';

describe('logger', () => {

  beforeEach(() => { setLogLevel('debug'); setPerfMode(true); });
  afterEach(() => { vi.restoreAllMocks(); setLogLevel('info'); setPerfMode(true); });

  it('perf returns the wrapped fn result', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {}); // mute the ⏱ timing line
    const out = log.perf('x', () => 41 + 1);
    expect(out).toBe(42);
  });

  it('perfAsync returns the awaited result', async () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {}); // mute the ⏱ timing line
    const out = await log.perfAsync('x', async () => 'done');
    expect(out).toBe('done');
  });

  it('perf still returns even when perf mode is off', () => {
    setPerfMode(false);
    expect(log.perf('x', () => 7)).toBe(7);
  });

  it('perf mode: timing prints at the CURRENT level (debug → console.debug)', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    setLogLevel('debug'); setPerfMode(true);
    log.perf('build', () => 1);
    expect(debug).toHaveBeenCalledOnce();
    expect(String(debug.mock.calls[0].at(-1))).toContain('⏱ build:');
  });

  it('perf mode off: no timing output', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    setPerfMode(false);
    log.perf('build', () => 1);
    log.time('span')('done');
    expect(info).not.toHaveBeenCalled();
    expect(debug).not.toHaveBeenCalled();
  });

  it('perf rides the current level sink (warn level → console.warn)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setLogLevel('warn'); setPerfMode(true);
    log.perf('build', () => 1);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('time() returns a stop function', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {}); // mute the ⏱ timing line
    const stop = log.time('span');
    expect(typeof stop).toBe('function');
    stop('note');   // does not throw
  });

  it('severity threshold gates output (warn hidden below error)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setLogLevel('error');
    log.warn('should be gated');
    expect(warn).not.toHaveBeenCalled();
    setLogLevel('warn');
    log.warn('now shown');
    expect(warn).toHaveBeenCalled();
  });

  it('scope() prefixes the log line', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    setLogLevel('debug');
    log.scope('caudex').info('hi');
    expect(info).toHaveBeenCalledWith('[caudex]', 'hi');
  });

});

describe('logger capture buffer', () => {

  beforeEach(() => {
    setLogLevel('info');
    clearLog();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });
  afterEach(() => { vi.restoreAllMocks(); setLogLevel('info'); clearLog(); });

  it('captures an emitted line with its level + args', () => {
    log.info('hello', 42);
    const last = getLogEntries().at(-1);
    expect(last?.level).toBe('info');
    expect(last?.args).toEqual(['hello', 42]);
  });

  it('tags entries from a scoped logger', () => {
    log.scope('caudex').warn('slow');
    const last = getLogEntries().at(-1);
    expect(last?.tag).toBe('[caudex]');
    expect(last?.level).toBe('warn');
  });

  it('does NOT capture below the level threshold (debug while level is info)', () => {
    log.debug('noise');
    expect(getLogEntries().length).toBe(0);
  });

  // emission-notify is DEFERRED: a log can be emitted from inside a $derived/template
  // evaluation (perf timers in view computations) — a synchronous subscriber writing
  // $state there crashes the emitting view (svelte state_unsafe_mutation). clear stays
  // synchronous (always a user-event context).
  it('notifies subscribers DEFERRED on new entries, sync on clear, stops after unsubscribe', async () => {
    let lastLen = -1;
    const unsub = subscribeLog((e) => { lastLen = e.length; });
    expect(lastLen).toBe(0);            // fires immediately with the current (empty) tail
    log.info('x');
    expect(lastLen).toBe(0);            // NOT notified inside the emitting stack
    await new Promise((r) => setTimeout(r, 0));
    expect(lastLen).toBe(1);            // …but on the next macrotask
    clearLog();
    expect(lastLen).toBe(0);            // clear notifies synchronously
    unsub();
    log.info('y');
    await new Promise((r) => setTimeout(r, 0));
    expect(lastLen).toBe(0);            // no notifications after unsubscribe
  });

  it('batches rapid emissions into one deferred notification carrying the full tail', async () => {
    let calls = 0;
    let lastLen = -1;
    const unsub = subscribeLog((e) => { calls++; lastLen = e.length; });
    calls = 0;                          // drop the immediate initial fire
    log.info('a');
    log.info('b');
    log.info('c');
    expect(calls).toBe(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(1);
    expect(lastLen).toBe(3);
    unsub();
  });

  it('caps the buffer size and keeps the newest', () => {
    for (let i = 0; i < 600; i++) log.info('n', i);
    expect(getLogEntries().length).toBeLessThanOrEqual(500);
    expect(getLogEntries().at(-1)?.args).toEqual(['n', 599]);
  });

});

describe('formatLogArg', () => {

  it('a string stays as it is', () => {
    expect(formatLogArg('indexVault failed:')).toBe('indexVault failed:');
  });

  it('an Error shows its stack, not {}', () => {
    const e: Error = new TypeError('cdx.addFiles is not a function');
    expect(formatLogArg(e)).toContain('TypeError: cdx.addFiles is not a function');
  });

  it('a WebKit stack (no message in it) still shows the message', () => {
    const e: Error = new TypeError('not a function');
    e.stack = 'assembleCaudex@http://localhost:1420/x.js:1:2';
    expect(formatLogArg(e)).toBe(
      'TypeError: not a function\n'
    + 'assembleCaudex@http://localhost:1420/x.js:1:2',
    );
  });

  it('an Error with no stack still shows its name + message', () => {
    const e: Error = new Error('boom');
    e.stack = undefined;
    expect(formatLogArg(e)).toBe('Error: boom');
  });

  it('a plain object stringifies', () => {
    expect(formatLogArg({ a: 1 })).toBe('{"a":1}');
  });

  it('failure: a circular object falls back to String() and says why', () => {
    const o: Record<string, unknown> = {};
    o.self = o;
    expect(formatLogArg(o)).toMatch(/^\[object Object\] \(not serializable: .*circular/i);
  });

  it('failure: a blocked localStorage at init is reported on the console and the defaults hold', async () => {
    const boom = (): never => { throw new DOMException('site data blocked', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: boom } as unknown as Storage);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      vi.resetModules();
      const fresh = await import('$lib/system/logger');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("read of 'logLevel' failed"), expect.any(DOMException));
      expect(fresh.isPerfMode()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

});
