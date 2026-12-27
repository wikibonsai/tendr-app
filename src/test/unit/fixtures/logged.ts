/**
 * the logger's buffer as a spec reads it: the dock's own read path, no console spy.
 * vitest-setup.ts empties the buffer before each spec
 */
import type * as synthesis from '@wikibonsai/synth-core';
import { getLogEntries } from '$lib/system/logger';
import type { LogEntry } from '$lib/system/logger';

/** the buffered lines at one level, oldest first */
export function logged(level: synthesis.LogLevel): LogEntry[] {
  return getLogEntries().filter((e: LogEntry): boolean => e.level === level);
}
