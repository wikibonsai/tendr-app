/**
 * timeSwitch: a tab or view switch logs one perf line once the frame that shows it has
 * painted. The line's ms runs to the task after that frame; its note is the ms to the
 * frame's start, so the gap between them is the frame's own style, layout and paint
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setLogLevel, setPerfMode } from '$lib/system/logger';
import type { LogEntry } from '$lib/system/logger';
import { timeSwitch } from '$lib/gui/multiplex/switch-probe';
import { logged } from '../../fixtures/logged';

/** the frames requested so far, run by `frame()` */
let frames: FrameRequestCallback[] = [];
const frame = (): void => { frames.splice(0).forEach((cb: FrameRequestCallback): void => cb(0)); };
/** past the task the frame queued */
const nextTask = (): Promise<void> => new Promise((resolve: () => void): void => { setTimeout(resolve, 0); });

/** the ms in a line's label and in its note */
function spans(line: string): { total: number; frame: number } {
  const m: RegExpMatchArray | null = line.match(/: (\d+\.\d)ms — frame (\d+\.\d)ms$/);
  if (!m) throw new Error(`not a switch line: ${line}`);
  return { total: Number(m[1]), frame: Number(m[2]) };
}

describe('timeSwitch', () => {

  beforeEach(() => {
    setLogLevel('info');
    setPerfMode(true);
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { frames.push(cb); return frames.length; });
  });
  afterEach(() => {
    setPerfMode(true);
    vi.unstubAllGlobals();
  });

  it('logs one [nav] line with its ms and the ms to the frame, once the frame has painted', async () => {
    timeSwitch('view switch');
    expect(frames).toHaveLength(1);
    frame();
    await nextTask();
    const lines: LogEntry[] = logged('info');
    expect(lines).toHaveLength(1);
    expect(lines[0].tag).toBe('[nav]');
    const line: string = String(lines[0].args[0]);
    expect(line).toMatch(/^⏱ view switch: \d+\.\dms — frame \d+\.\dms$/);
    expect(spans(line).frame).toBeLessThanOrEqual(spans(line).total);
  });

  it('logs nothing before the frame, nor when the frame starts', async () => {
    timeSwitch('tab switch');
    await nextTask();
    expect(logged('info')).toHaveLength(0);
    frame();
    expect(logged('info')).toHaveLength(0);
    await nextTask();
    expect(logged('info')).toHaveLength(1);
  });

  it('two switches before a frame log two lines', async () => {
    timeSwitch('tab switch');
    timeSwitch('view switch');
    frame();
    await nextTask();
    expect(logged('info').map((e: LogEntry): string => String(e.args[0]).split(':')[0])).toEqual([
      '⏱ tab switch', '⏱ view switch',
    ]);
  });

  it('with perf mode off, asks for no frame and logs nothing', async () => {
    setPerfMode(false);
    timeSwitch('tab switch');
    expect(frames).toHaveLength(0);
    await nextTask();
    expect(logged('info')).toHaveLength(0);
    expect(logged('debug')).toHaveLength(0);
  });

});
