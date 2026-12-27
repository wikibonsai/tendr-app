/**
 * the perf line for a tab or view switch: `⏱ tab switch: 212.4ms — frame 180.2ms`. The ms
 * runs from the switch to the task after the frame that shows it, so it covers that frame's
 * style, layout and paint; the note is the ms to the frame's start. Prints only in perf mode
 */

import type * as synthesis from '@wikibonsai/synth-core';
import { isPerfMode, log } from '$lib/system/logger';

const nlog: synthesis.Logger = log.scope('nav');

/** time a switch to the paint that shows it, logged under `label` */
export function timeSwitch(label: string): void {
  if (!isPerfMode() || typeof requestAnimationFrame === 'undefined') return;
  const start: number = performance.now();
  const stop: (note?: string) => void = nlog.time(label);
  requestAnimationFrame((): void => {
    const frame: number = performance.now() - start;
    // a task queued in a frame callback runs once that frame has painted
    setTimeout((): void => { stop(`frame ${frame.toFixed(1)}ms`); }, 0);
  });
}
