/**
 * the app's logger: synth-core's `createLogger` with the app's sink (the console plus
 * the ring buffer the in-app dev panel reads) and the app's level + perf settings.
 * The app wires it into core once at startup via `setLogger` (see init.ts).
 *
 * Perf is a MODE, not a level: while on, perf / perfAsync / time print
 * `⏱ label: N.Nms` at the current level; while off they print nothing.
 *
 * Config (browser only; workers/tests fall back to defaults, since localStorage
 * isn't available there):
 *   localStorage.logLevel = 'debug' | 'info' | 'warn' | 'error'   (default 'info')
 *   localStorage.logPerf  = '1' | '0'  to enable/disable perf mode (default on)
 *
 * Usage (app-side — core logs through the injected port, not this directly):
 *   import { log } from '$lib/system/logger';
 *   const clog = log.scope('caudex');
 *   clog.info('scanning', files.length, 'files');
 *   const idx = clog.perf('assembleIndex', () => assembleIndex(parsed));      // sync
 *   const parsed = await clog.perfAsync('parseFiles', () => parseFilesAsync(files));
 *   const stop = clog.time('indexVault'); …; stop(`${files.length} files`); // manual span
 */

import * as synthesis from '@wikibonsai/synth-core';

function readLS(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch (e: unknown) {
    // the logger is not up yet: the console is the only channel for its own init failure
    console.warn(`logger: read of '${key}' failed (localStorage blocked); using the default:`, e);
    return null;
  }
}

const LEVELS: readonly synthesis.LogLevel[] = ['debug', 'info', 'warn', 'error'];
const storedLevel: string | null = readLS('logLevel');
let level: synthesis.LogLevel = LEVELS.find((l: synthesis.LogLevel): boolean => l === storedLevel) ?? 'info';
let perfMode: boolean = readLS('logPerf') !== '0';

/** raise/lower the severity threshold at runtime (e.g. from a settings toggle) */
export function setLogLevel(next: synthesis.LogLevel): void { level = next; }
/** toggle perf mode at runtime — when on, timings print at the current level */
export function setPerfMode(on: boolean): void { perfMode = on; }
/** whether perf mode is currently on */
export function isPerfMode(): boolean { return perfMode; }

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// capture buffer

// A packaged (release) build doesn't surface console.* without native devtools,
// so mirror every emitted line into a bounded ring buffer the in-app dev panel
// reads/subscribes to. Only lines that PASS the level threshold are captured
// (the tail matches what the console would show).

export interface LogEntry extends synthesis.LogLine {
  ts: number;
}

const LOG_BUFFER_MAX = 500;
const logBuffer: LogEntry[] = [];
const logSubscribers = new Set<(entries: readonly LogEntry[]) => void>();

/**
 * notify DEFERRED (batched to a macrotask): an emission can originate inside a
 * $derived/template evaluation (perf timers in view computations) — a synchronous
 * subscriber writing $state there (DevPanel) crashes the EMITTING view
 * (svelte state_unsafe_mutation)
 */
let notifyPending: boolean = false;

function notifySubscribers(): void {
  for (const cb of logSubscribers) cb(logBuffer);
}

function captureLog(line: synthesis.LogLine): void {
  logBuffer.push({ ...line, ts: now() });
  if (logBuffer.length > LOG_BUFFER_MAX) logBuffer.shift();
  if (notifyPending) return;
  notifyPending = true;
  setTimeout((): void => { notifyPending = false; notifySubscribers(); }, 0);
}

/** the current captured log tail (oldest → newest, capped at LOG_BUFFER_MAX) */
export function getLogEntries(): readonly LogEntry[] { return logBuffer; }

/**
 * one log arg as text. An Error shows its message + stack: JSON.stringify would print `{}`,
 * and a WebKit stack carries no message
 */
export function formatLogArg(a: unknown): string {
  if (typeof a === 'string') return a;
  if (a instanceof Error) {
    const head: string = `${a.name}: ${a.message}`;
    if (!a.stack) return head;
    return a.stack.includes(a.message) ? a.stack : `${head}\n${a.stack}`;
  }
  try {
    return JSON.stringify(a);
  } catch (e: unknown) {
    // a circular or BigInt value cannot be JSON-encoded: keep its String() form and say why
    return `${String(a)} (not serializable: ${e instanceof Error ? e.message : String(e)})`;
  }
}

/** drop the captured tail (sync notify — always a user-event context) */
export function clearLog(): void {
  logBuffer.length = 0;
  notifySubscribers();
}

/** subscribe to buffer changes (fires immediately with the current tail); returns an unsubscribe */
export function subscribeLog(cb: (entries: readonly LogEntry[]) => void): () => void {
  logSubscribers.add(cb);
  cb(logBuffer);
  return (): void => { logSubscribers.delete(cb); };
}

function consoleAndBuffer(line: synthesis.LogLine): void {
  captureLog(line);
  // looked up per line, so a console patched after load (devtools, specs) still sees it
  const sink: (...args: unknown[]) => void = console[line.level];
  if (line.tag) sink(line.tag, ...line.args); else sink(...line.args);
}

/** root logger. Use `log.scope('name')` for a namespaced child */
export const log: synthesis.Logger = synthesis.createLogger({
  sink: consoleAndBuffer,
  level: (): synthesis.LogLevel => level,
  perf: (): boolean => perfMode,
  now,
});
