import { describe, it, expect, vi } from 'vitest';
import { createDebounced } from '$lib/gui/reactive/debounced';

describe('createDebounced', () => {

  it('runs the scheduled fn after the delay', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const d = createDebounced(300);
      d.schedule(fn);
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(fn).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('debounces — rapid schedules collapse to one run (latest fn wins)', () => {
    vi.useFakeTimers();
    try {
      const a = vi.fn();
      const b = vi.fn();
      const d = createDebounced(200);
      d.schedule(a);
      d.schedule(b);   // resets the timer, replaces the pending fn
      vi.advanceTimersByTime(200);
      expect(a).not.toHaveBeenCalled();
      expect(b).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('flush() runs the pending fn immediately and clears the timer', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const d = createDebounced(500);
      d.schedule(fn);
      d.flush();
      expect(fn).toHaveBeenCalledTimes(1);   // ran now, not in 500ms
      vi.advanceTimersByTime(500);
      expect(fn).toHaveBeenCalledTimes(1);   // timer was cleared — no second run
    } finally { vi.useRealTimers(); }
  });

  it('cancel() drops the pending run', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const d = createDebounced(300);
      d.schedule(fn);
      d.cancel();
      vi.advanceTimersByTime(300);
      expect(fn).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('flush() / cancel() with nothing pending are safe no-ops', () => {
    const d = createDebounced(100);
    expect(() => { d.flush(); d.cancel(); }).not.toThrow();
  });

});
